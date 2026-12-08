export default async function dictationRateLimit() {}

export const config = {
  path: '/.netlify/functions/dictation',
  method: 'POST',
  rateLimit: {
    windowLimit: 6,
    windowSize: 60,
    aggregateBy: ['ip', 'domain'],
  },
};
