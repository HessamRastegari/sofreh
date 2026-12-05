import type { OrderStatus, StaffRole } from '../../shared/orderStateMachine.ts';

export interface Category { id: string; nameFa: string; nameEn: string }
export interface MenuItem {
  id: string; categoryId: string; nameFa: string; nameEn: string; descFa: string; descEn: string;
  price: number; prepMinutes: number; image: string | null; available: boolean; featured: boolean; version?: number;
}
export interface Tenant { slug: string; nameFa: string; nameEn: string; taglineFa: string; taglineEn: string; cityFa: string; cityEn: string }
export interface GuestMenu { tenant: Tenant; table: { label: string; seats: number }; categories: Category[]; items: MenuItem[]; kitchen: { openTickets: number } }
export interface OrderItem { id: string; menuItemId: string; nameFa: string; nameEn: string; unitPrice: number; quantity: number; note: string }
export interface Order {
  id: string; orderNo: number; businessDay: string; status: OrderStatus; version: number; tableId: string; tableLabel: string; source: 'qr' | 'staff';
  total: number; note: string; paymentMethod: string | null; cancelReason: string | null;
  eta: { minutes: number; low: number; high: number; source: string } | null;
  placedAt: string; acceptedAt: string | null; preparingAt: string | null; readyAt: string | null; servedAt: string | null; paidAt: string | null; cancelledAt: string | null;
  items: OrderItem[];
}
export interface Me { user: { id: string; fullName: string; email: string; role: StaffRole }; tenant: Tenant & { id: string } }
export interface Bill {
  orderId: string; orderNo: number; businessDay: string; restaurant: { nameFa: string; nameEn: string }; tableLabel: string;
  status: OrderStatus; paymentMethod: string | null; placedAt: string; paidAt: string | null;
  lines: { nameFa: string; nameEn: string; quantity: number; unitPrice: number; lineTotal: number; note: string }[];
  total: number;
}
