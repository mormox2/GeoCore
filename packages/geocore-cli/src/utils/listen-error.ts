import { CliError, errorMessage } from "./cli-error.js";

/** Turns a failed `server.listen` into a message that says what to do about it. */
export function toListenError(err: unknown, address: { port: number; host: string }): CliError {
  const { port, host } = address;
  const code = (err as { code?: unknown } | null)?.code;
  switch (code) {
    case "EADDRINUSE":
      return new CliError(
        "SERVER_ERROR",
        `Port ${port} is already in use on ${host}. Stop the program that uses it, or choose another port with --port.`
      );
    case "EACCES":
      return new CliError("SERVER_ERROR", `Not allowed to listen on ${host}:${port}. Choose another port with --port.`);
    case "EADDRNOTAVAIL":
    case "ENOTFOUND":
      return new CliError("SERVER_ERROR", `Host ${host} is not an address of this computer. Check --host.`);
    default:
      return new CliError("SERVER_ERROR", `Cannot listen on ${host}:${port}: ${errorMessage(err)}`);
  }
}
