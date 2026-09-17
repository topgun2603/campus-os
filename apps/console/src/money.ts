/**
 * Paise to rupees, the Indian way.
 *
 * 1234500 paise is ₹12,345 and it groups as 12,345 - but 123456700 is
 * ₹12,34,567, with the lakh and crore breaks rather than thousands all the
 * way up. en-IN knows this; en-US does not, and a fee figure written
 * 1,234,567 reads as foreign software to the person checking it.
 *
 * This exists reluctantly. The finance endpoints return `{ paise, display }`
 * so that no consumer has to divide by a hundred and guess at rounding, and
 * that is the right shape - but the staff and payroll endpoints return bare
 * paise integers, so a screen showing a payslip has no display string to
 * use. Until those agree, this is the one place in the console that does
 * the conversion, and its test pins it to the examples in the finance
 * contract so the two cannot drift apart quietly.
 */
export function rupees(paise: number): string {
  const whole = Math.round(paise / 100);
  return `₹${whole.toLocaleString('en-IN')}`;
}
