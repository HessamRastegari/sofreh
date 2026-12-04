import { one, type Tx } from '../db/client.ts';
import { baselinePrediction, buildFeatures, explain, isEtaModelParams, predictEta, trainEtaModel, type EtaFeatures, type EtaItem, type EtaPrediction, type TrainingSample } from '../ml/eta.ts';
import { publish } from '../lib/events.ts';

export interface EtaResult extends EtaPrediction {
  source: 'model' | 'baseline';
  features: EtaFeatures;
}

export async function activeModel(tx: Tx) {
  const [m] = await tx`SELECT id, params FROM eta_models WHERE active LIMIT 1`;
  return m && isEtaModelParams(m.params) ? { id: m.id as string, params: m.params } : null;
}

/** Predict prep time for a ticket given the kitchen's load right now. */
export async function estimate(tx: Tx, items: EtaItem[], timezone: string, at = new Date(), excludeOrderId?: string): Promise<EtaResult> {
  const { open } = one(await tx`
    SELECT count(*)::int AS open FROM orders
     WHERE status IN ('accepted', 'preparing') AND (${excludeOrderId ?? null}::uuid IS NULL OR id <> ${excludeOrderId ?? null})`);
  const features = buildFeatures({ items, openTickets: open, acceptedAt: at, timezone });
  const model = await activeModel(tx);
  if (model) return { ...predictEta(model.params, features), source: 'model', features };
  return { ...baselinePrediction(features), source: 'baseline', features };
}

export async function explainEta(tx: Tx, features: EtaFeatures) {
  const model = await activeModel(tx);
  return model ? explain(model.params, features) : null;
}

/**
 * Retrain from this tenant's completed orders. Labels: minutes from
 * acceptance to ready, using the features captured at acceptance time
 * (so there is no leakage from information that arrived later).
 */
export async function retrain(tx: Tx, tenantId: string, trigger: 'manual' | 'auto') {
  const rows = await tx`
    SELECT eta_features, accepted_at, extract(epoch FROM ready_at - accepted_at) / 60 AS minutes
      FROM orders
     WHERE ready_at IS NOT NULL AND accepted_at IS NOT NULL AND eta_features IS NOT NULL
     ORDER BY accepted_at DESC
     LIMIT 5000`;
  const samples: TrainingSample[] = rows
    .map((r) => ({ features: r.etaFeatures as EtaFeatures, minutes: Number(r.minutes), at: new Date(r.acceptedAt) }))
    .filter((s) => Number.isFinite(s.minutes) && s.minutes > 0 && s.minutes < 240);

  const result = trainEtaModel(samples);
  if (!result.ok) return { trained: false as const, reason: result.reason, samples: result.samples, required: result.required };

  const m = result.model;
  if (m.activate) await tx`UPDATE eta_models SET active = false WHERE active`;
  const [row] = await tx`
    INSERT INTO eta_models ${tx({ tenantId, nTrain: m.nTrain, nTest: m.nTest, maeModel: m.maeModel, maeBaseline: m.maeBaseline, params: tx.json(m.params as never), active: m.activate, trigger })}
    RETURNING id, trained_at`;
  await publish(tx, { tenantId, type: 'model' });
  return { trained: true as const, id: row!.id as string, activated: m.activate, maeModel: m.maeModel, maeBaseline: m.maeBaseline, nTrain: m.nTrain, nTest: m.nTest };
}

/** Auto-retrain once enough new orders completed since the last training run. */
export async function shouldAutoRetrain(tx: Tx, every: number): Promise<boolean> {
  const [r] = await tx`
    SELECT count(*)::int AS n FROM orders
     WHERE ready_at IS NOT NULL
       AND ready_at > coalesce((SELECT max(trained_at) FROM eta_models), '-infinity')`;
  return (r!.n as number) >= every;
}
