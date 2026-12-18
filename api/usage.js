import { serveUsage } from './_usage-handler.js';

export default function usage(request, response) {
  return serveUsage(request, response, 'usage');
}
