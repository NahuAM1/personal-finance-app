/** Two-letter initials from the local part of an email ("juan.perez@x.com" -> "JP"). */
export function getInitials(email: string): string {
  return email
    .split('@')[0]
    .split('.')
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}
