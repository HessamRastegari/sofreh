import type { FastifyReply, FastifyRequest } from 'fastify';
import type { StaffRole } from '../../shared/orderStateMachine.ts';
import { forbidden, unauthorized } from './errors.ts';

export const SESSION_COOKIE = 'sofreh_session';

export interface StaffPrincipal {
  sessionId: string;
  userId: string;
  tenantId: string;
  role: StaffRole;
  fullName: string;
  email: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    staff?: StaffPrincipal;
  }
}

/** Returns the authenticated staff member or throws 401. */
export function requireStaff(req: FastifyRequest): StaffPrincipal {
  if (!req.staff) throw unauthorized();
  return req.staff;
}

/** Returns the staff member if their role is in `roles`, else throws 401/403. */
export function requireRole(req: FastifyRequest, ...roles: StaffRole[]): StaffPrincipal {
  const s = requireStaff(req);
  if (!roles.includes(s.role)) throw forbidden();
  return s;
}

export type Reply = FastifyReply;
