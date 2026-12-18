export function statusTone(status: string): 'neutral' | 'blue' | 'green' | 'red' | 'amber' {
  if (status === 'PAID') return 'green';
  if (status === 'CANCELLED') return 'red';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'VALIDATED') return 'blue';
  return 'neutral';
}
