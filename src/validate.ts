// Checks a report against schema/v1.json, the one list of what may be
// sent. Only the parts of JSON Schema that file uses: object (with
// additionalProperties false), required, properties, enum, const, string
// (pattern, minLength, maxLength), integer (minimum, maximum), boolean,
// $ref to #/$defs, and the top-level oneOf, chosen by each branch's "type"
// const. Anything else in the schema is a programming error.

import schemaJSON from "../schema/v1.json" with { type: "json" };

type Node = Record<string, any>;
const schema = schemaJSON as Node;

export type ReportType = "ping" | "feedback" | "crash";

function resolve(n: Node): Node {
  if (typeof n.$ref === "string") {
    const m = /^#\/\$defs\/([a-z_]+)$/.exec(n.$ref);
    if (!m || !schema.$defs[m[1]]) throw new Error("schema: bad $ref " + n.$ref);
    return schema.$defs[m[1]];
  }
  return n;
}

function check(v: unknown, node: Node, path: string): string | null {
  const n = resolve(node);
  if ("const" in n) return v === n.const ? null : `${path}: must be ${JSON.stringify(n.const)}`;
  if (Array.isArray(n.enum)) return n.enum.includes(v) ? null : `${path}: not allowed`;
  switch (n.type) {
    case "string": {
      if (typeof v !== "string") return `${path}: not a string`;
      const len = [...v].length;
      if (n.minLength !== undefined && len < n.minLength) return `${path}: too short`;
      if (n.maxLength !== undefined && len > n.maxLength) return `${path}: too long`;
      if (n.pattern && !new RegExp(n.pattern).test(v)) return `${path}: bad format`;
      return null;
    }
    case "integer":
      if (typeof v !== "number" || !Number.isInteger(v)) return `${path}: not an integer`;
      if (n.minimum !== undefined && v < n.minimum) return `${path}: too small`;
      if (n.maximum !== undefined && v > n.maximum) return `${path}: too large`;
      return null;
    case "boolean":
      return typeof v === "boolean" ? null : `${path}: not a boolean`;
    case "object": {
      if (!v || typeof v !== "object" || Array.isArray(v)) return `${path}: not an object`;
      const props: Node = n.properties ?? {};
      for (const k of n.required ?? []) {
        if (!(k in v)) return `${path}.${k}: missing`;
      }
      for (const [k, x] of Object.entries(v)) {
        if (!(k in props)) return `${path}.${k}: not allowed`;
        const e = check(x, props[k], `${path}.${k}`);
        if (e) return e;
      }
      return null;
    }
    default:
      throw new Error("schema: unsupported node at " + path);
  }
}

// validate returns null when |v| is a report of |type|, else why not.
export function validate(v: unknown, type: ReportType): string | null {
  const branch = (schema.oneOf as Node[]).find((b) => b.properties?.type?.const === type);
  if (!branch) throw new Error("schema: no branch for " + type);
  return check(v, branch, "$");
}

// The ping's features, in the schema's order: Analytics Engine keeps them
// as doubles by position (ping.ts), so new ones go at the end.
export function featureNames(): string[] {
  const ping = (schema.oneOf as Node[]).find((b) => b.properties?.type?.const === "ping")!;
  return Object.keys(ping.properties.features.properties);
}

// A group of the ping beyond its features (uses, states, settings), in the
// schema's order, nested objects flattened with dots ("panes.you"). Enums
// are kept as blobs, counts and booleans as doubles, by position: new ones
// go at the end.
export interface GroupField {
  name: string;
  kind: "count" | "bool" | "blob";
}

export const PING_GROUPS = ["uses", "states", "settings"] as const;
export type PingGroup = (typeof PING_GROUPS)[number];

export function groupFields(group: PingGroup): GroupField[] {
  const ping = (schema.oneOf as Node[]).find((b) => b.properties?.type?.const === "ping")!;
  const out: GroupField[] = [];
  const walk = (node: Node, prefix: string) => {
    for (const [key, child] of Object.entries(resolve(node).properties as Record<string, Node>)) {
      const n = resolve(child);
      const name = prefix + key;
      if (n.type === "object") walk(n, name + ".");
      else out.push({ name, kind: Array.isArray(n.enum) ? "blob" : n.type === "boolean" ? "bool" : "count" });
    }
  };
  walk(ping.properties[group], "");
  return out;
}

export function schemaVersion(): number {
  const ping = (schema.oneOf as Node[]).find((b) => b.properties?.type?.const === "ping")!;
  return ping.properties.schema.const;
}
