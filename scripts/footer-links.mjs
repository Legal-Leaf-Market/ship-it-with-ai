export const APPROVED_FAMILY_HOSTS = [
  'heartofcolumbus.shop',
  'kawaiikatz.heartofcolumbus.shop',
  'legalleafmarket.shop',
];

export function familyHostsFromFooter(footer) {
  return [...footer.matchAll(/<a\b[^>]*\bhref="https:\/\/([^/"\s]+)/g)]
    .map(match => match[1]);
}
