import { render, renderLine, renderError } from "../render/index.ts";
import type { GlobalOpts } from "../cli.ts";

import { Omlx } from "../sdk.ts";

/**
 * Parse a duration into milliseconds. Accepts a unit suffix (`500ms`, `30s`,
 * `2m`, `1h`); a bare number is treated as milliseconds. Returns null if the
 * input is not a positive, finite duration.
 */
export function parseDuration(input: string): number | null {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(input.trim());
  if (!match) return null;

  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;

  const multiplier = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 }[
    match[2] ?? "ms"
  ]!;
  return Math.round(value * multiplier);
}

export async function execCommand(
  args: string[],
  opts: GlobalOpts,
): Promise<void> {
  // Pull exec-specific flags out of args; the rest is the expression.
  let timeoutMs: number | undefined;
  const exprParts: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let rawTimeout: string | undefined;

    if (arg === "--timeout") {
      if (i + 1 >= args.length) {
        process.stderr.write("exec: --timeout requires a value (e.g. 30s)\n");
        process.exit(2);
      }
      rawTimeout = args[++i];
    } else if (arg?.startsWith("--timeout=")) {
      rawTimeout = arg.slice("--timeout=".length);
    } else if (arg !== undefined) {
      exprParts.push(arg);
      continue;
    }

    if (rawTimeout !== undefined) {
      const parsed = parseDuration(rawTimeout);
      if (parsed === null) {
        process.stderr.write(
          `exec: invalid --timeout '${rawTimeout}' — expected a positive duration like 30s, 2m, 500ms, or bare ms\n`,
        );
        process.exit(2);
      }
      timeoutMs = parsed;
    }
  }

  const code = exprParts.join(" ").trim();
  if (!code) {
    process.stderr.write("exec: no expression provided\n");
    process.exit(2);
  }

  // Resolve config from opts overrides
  const { resolveConfig } = await import("../client/config.ts");
  const config = await resolveConfig({
    baseUrl: opts.baseUrl,
    apiKey: opts.apiKey,
    timeoutMs,
  });

  // Seed the transport singleton so these overrides reach the actual fetch —
  // request() otherwise resolves its own config and ignores them.
  const { configureTransport } = await import("../client/transport.ts");
  configureTransport(config);

  const omlx = new Omlx(config);

  const print = (v: unknown): void => {
    if (typeof v === "string") renderLine(v);
    else render(v);
  };

  const json = (v: unknown): string => JSON.stringify(v, null, 2);

  // eslint-disable-next-line no-new-func
  const build = (body: string): ((...args: unknown[]) => Promise<unknown>) =>
    new Function("omlx", "print", "json", body) as (
      ...args: unknown[]
    ) => Promise<unknown>;

  // Mode is chosen at *construction* time only. Expression mode wraps the code
  // in `return (...)`, which is a SyntaxError for statements — that throw is
  // what selects statement mode. A runtime rejection must never fall through
  // to the second mode: doing so re-runs the whole expression, doubling every
  // side effect and every request (and doubling the effective --timeout).
  let fn: (...args: unknown[]) => Promise<unknown>;
  try {
    fn = build(
      `return (async (omlx, print, json) => { return (${code}); })(omlx, print, json);`,
    );
  } catch {
    try {
      fn = build(
        `return (async (omlx, print, json) => { ${code} })(omlx, print, json);`,
      );
    } catch (syntaxError) {
      renderError(syntaxError);
      process.exit(1);
    }
  }

  let result: unknown;
  try {
    result = await fn(omlx, print, json);
  } catch (runtimeError) {
    renderError(runtimeError);
    process.exit(1);
  }

  if (result !== undefined) {
    if (typeof result === "string") {
      renderLine(result);
    } else {
      render(result);
    }
  }
}
