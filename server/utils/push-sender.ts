import type { PushMessage, PushRegistrationRow } from '../domain/push'

/** A device a Push message goes to: the push service's address and the device's keys. */
export type PushDevice = Pick<PushRegistrationRow, 'endpoint' | 'p256dh' | 'auth'>

/** What a push service made of a message: delivered, the registration is gone (to be deleted), or anything else (logged). */
export type PushOutcome = 'sent' | 'gone' | 'failed'

/** Sends one Push message to one device. It never throws. */
export interface PushSender {
  send(device: PushDevice, message: PushMessage): Promise<PushOutcome>
}
