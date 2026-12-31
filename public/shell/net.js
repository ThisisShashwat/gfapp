// One way to talk to the server: an acknowledged emit that never throws and toasts errors.

const ACK_TIMEOUT_MS = 8000;

export function createRequester(socket, toast) {
  return async function request(event, payload = {}, { quiet = false } = {}) {
    let ack;
    if (!socket.connected) {
      ack = { error: 'Not connected yet. Hang on a sec.' };
    } else {
      try {
        ack = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck(event, payload);
      } catch {
        ack = { error: 'The server did not answer. Try again.' };
      }
    }
    ack = ack && typeof ack === 'object' ? ack : { error: 'Unexpected reply from the server' };
    if (ack.error && !quiet) toast(ack.error);
    return ack;
  };
}
