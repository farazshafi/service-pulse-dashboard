import { serveUsage } from './_usage-handler.js';

export default function dashboard(request, response) {
  return serveUsage(request, response, 'dashboard');
}
