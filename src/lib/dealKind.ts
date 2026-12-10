import type { Deal, DealKind, ProductService } from '../types'

/**
 * The services we're paid on recovery rather than on delivery.
 *
 * Only debt collection: iCollect and In-Person Debt Collection are quoted and invoiced like
 * any other service, despite the names.
 */
const HANDOVER_SERVICES: string[] = ['Debt Collection']

export function isHandoverService(service?: string): boolean {
  return Boolean(service && HANDOVER_SERVICES.includes(service))
}

/** Deals created before the distinction existed carry no kind, so it's read off the service. */
/**
 * A DEAL IS A SERVICE WE QUOTE FOR; DEBT COLLECTION IS NOT ONE (Stephan, 10 Dec, Raptor H23).
 *
 * "Leads is just everybody that's coming in ... then we need to have leads that are distinguished
 * to be for debt collection services, and then the deals area is purely for the letter of demands,
 * listings, all the other services except the debt collection." So a debt collection enquiry is
 * worked ON THE LEAD -- mandate sent from it, converted to a client when it is signed -- and
 * never opened as a deal. The signed mandate is still recorded as a Won Handover deal at
 * conversion, because the Mandates card and the client's first three months read it; it is a
 * record of a signature, not a card on the board.
 */
export function isDealService(service?: string): boolean {
  return !isHandoverService(service)
}

/** A deal that belongs on the Deals board: a quoted service, never a handover mandate. */
export function isBoardDeal(deal: Pick<Deal, 'kind' | 'service'>): boolean {
  return dealKind(deal) === 'Service'
}

/** Is this lead (also) asking for debt collection? Read off its services, never stored. */
export function isDebtCollectionLead(lead: { services?: string[]; serviceInterested?: string }): boolean {
  if (lead.services && lead.services.length > 0) return lead.services.some(isHandoverService)
  return isHandoverService(lead.serviceInterested)
}

/** Which of the three Leads lists a lead is on. A lead asking for both is a debt collection lead. */
export type LeadGroup = 'debt-collection' | 'services' | 'undecided'
export function leadGroup(lead: { services?: string[]; serviceInterested?: string }): LeadGroup {
  if (isDebtCollectionLead(lead)) return 'debt-collection'
  return (lead.services && lead.services.length > 0) || lead.serviceInterested ? 'services' : 'undecided'
}

export function dealKind(deal: Pick<Deal, 'kind' | 'service'>): DealKind {
  return deal.kind ?? (isHandoverService(deal.service) ? 'Handover' : 'Service')
}

export function kindForService(service?: ProductService | string): DealKind {
  return isHandoverService(service) ? 'Handover' : 'Service'
}

/**
 * What the middle stage is called on a particular deal. One column on the board, the right
 * word on each card — a debt-collection client is sent a mandate, not a quotation, and a deal
 * that needed both says so.
 */
export function dealStageLabel(deal: Pick<Deal, 'kind' | 'service' | 'stage' | 'quotationSentAt' | 'mandateSentAt'>): string {
  // Mandate Sent is a stage in its own right now, so the label is simply the stage. The one
  // case worth spelling out is a service deal that has had both documents go out.
  if (deal.stage === 'Quotation Sent' && deal.quotationSentAt && deal.mandateSentAt) return 'Quotation & Mandate Sent'
  return deal.stage
}

/** Kept as a seam for headings that once had to cover two kinds at once; they no longer do. */
export function stageColumnLabel(stage: Deal['stage']): string {
  return stage
}

/**
 * Which open stage a deal of this kind belongs in.
 *
 * A service deal goes out for quotation; a handover goes out for mandate. They are different
 * documents asking for different things, and now different columns.
 */
export function openStageForDeal(deal: Pick<Deal, 'kind' | 'service'>): Deal['stage'] {
  return dealKind(deal) === 'Handover' ? 'Mandate Sent' : 'Quotation Sent'
}

/** A handover earns nothing at signature, so it has no deal value to show — only a book. */
export function hasDealValue(deal: Pick<Deal, 'kind' | 'service'>): boolean {
  return dealKind(deal) === 'Service'
}

/**
 * What a deal is worth, in whichever currency that kind of deal is measured in.
 *
 * A handover's `value` is deliberately zero — a signed book earns nothing at signature — so
 * ranking a mixed list by `value` alone puts every mandate at the bottom, and the debt
 * collection side of the business disappears from any "largest deals" table entirely. This
 * returns the figure that actually describes the deal's size, and `dealSizeLabel` says which
 * one it is so the two are never silently added together.
 */
export function dealSize(deal: Pick<Deal, 'kind' | 'service' | 'value' | 'handoverAmount'>): number {
  return dealKind(deal) === 'Handover' ? (deal.handoverAmount ?? 0) : deal.value
}

/** The word for what `dealSize` returned, so a column of mixed deals stays honest. */
export function dealSizeLabel(deal: Pick<Deal, 'kind' | 'service'>): string {
  return dealKind(deal) === 'Handover' ? 'book' : 'fee'
}
