export type ServiceKey = 'repair' | 'customer-care' | 'miniloan'

export type TicketStatus =
  | 'WAITING'
  | 'CALLED'
  | 'SERVING'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'UNATTENDED'
  | 'CANCELLED'
  | 'REASSIGNED'

export type PrintStatus = 'PENDING' | 'PRINTING' | 'PRINTED' | 'FAILED' | 'RETRY_PENDING' | 'REPRINTED'
export type TellerMode = 'ALL SERVICES' | ServiceKey
export const PHONE_BRANDS = ['TECNO', 'INFINIX', 'REDMI', 'VIVO', 'OPPO', 'VILLAON', 'LENIX', 'ITEL', 'SAMSUNG', 'ZTE', 'REALME', 'HONOR', 'NEON', 'OTHER'] as const
export type PhoneBrand = typeof PHONE_BRANDS[number]

export interface ServiceDefinition {
  key: ServiceKey
  name: string
  prefix: string
  color: string
  softColor: string
}

export interface Ticket {
  id: string
  number: string
  service: ServiceKey
  phoneCanonical: string
  registeredAt: string
  businessDate: string
  queueSequence: number
  status: TicketStatus
  printStatus: PrintStatus
  callCount: number
  lastCalledAt?: string
  tellerId?: string
  repeat: boolean
  notes?: string
  deviceImei?: string
  phoneBrand?: PhoneBrand
  tellerComments?: string
  serviceStartedAt?: string
  serviceCompletedAt?: string
  detailsUpdatedAt?: string
}

export interface Teller {
  id: string
  name: string
  counter: string
  mode: TellerMode
  role?: string
}

export interface QueueSnapshot {
  tickets: Ticket[]
  tellers: Teller[]
  lastUpdatedAt: string
}

export interface DisplayCall {
  id: string
  number: string
  service: ServiceKey
  status: TicketStatus
  callCount: number
  lastCalledAt: string
  counter: string
}
