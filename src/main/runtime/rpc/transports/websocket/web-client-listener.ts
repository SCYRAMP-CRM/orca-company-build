import type { RequestListener } from 'node:http'
import { createCrmNotesRelay, crmNotesRelayConfigured } from './crm-notes-relay'
import { createLocalCrmScreen } from './local-crm-screen'
import { createWebClientServiceHandler, type WebClientService } from './static-web-client-handler'

/**
 * What the server's HTTP port answers: the bundled web client, plus the Notes relay's own allow-listed routes and
 * this computer's own CRM screen. Each answers only while its switch file exists in the profile folder (see
 * crm-notes-relay.ts and local-crm-screen.ts).
 */
export function createWebClientListener(service: WebClientService | undefined): RequestListener {
  const webClient = createWebClientServiceHandler(service)
  const notesRelay = createCrmNotesRelay({
    enabled: crmNotesRelayConfigured(process.env.ORCA_USER_DATA)
  })
  const crmScreen = createLocalCrmScreen(process.env.ORCA_USER_DATA)
  const answer: RequestListener = (request, response) => {
    if (notesRelay.handles(request.url)) {
      void notesRelay.handle(request, response)
      return
    }
    webClient(request, response)
  }
  return (request, response) => {
    if (!crmScreen.handles(request)) {
      answer(request, response)
      return
    }
    void crmScreen.handle(request, response).then((handled) => {
      if (!handled) {
        answer(request, response)
      }
    })
  }
}
