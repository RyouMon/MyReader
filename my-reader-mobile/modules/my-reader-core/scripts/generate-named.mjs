// Derive named requests from UBRN alone. A call site is never a generation input.
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import ts from "typescript"

function statements(file) {
  return ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
  ).statements
}

const output = process.argv[2]
const lines = [
  "// Generated from UniFFI function signatures. Run pnpm core:generate-bindings.",
  'import * as core from "../index"',
]
for (const filename of readdirSync(output).sort()) {
  if (!filename.endsWith("-ffi.ts")) continue
  for (const item of statements(
    join(output, filename.replace(/-ffi\.ts$/, ".ts")),
  )) {
    if (
      !ts.isFunctionDeclaration(item) ||
      !item.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    )
      continue
    const name = item.name?.text
    if (!name) continue
    const fields = [],
      values = []
    for (const [index, param] of item.parameters.entries()) {
      if (!ts.isIdentifier(param.name))
        throw new Error(`Unsupported argument on ${name}`)
      const key = param.name.text
      // AbortSignal belongs to the runtime and is not part of the request record.
      if (
        key === "asyncOpts_" &&
        param.questionToken &&
        index === item.parameters.length - 1
      )
        continue
      const optional =
        param.questionToken ||
        (param.type &&
          ts.isUnionTypeNode(param.type) &&
          param.type.types.some(
            (t) => t.kind === ts.SyntaxKind.UndefinedKeyword,
          ))
      fields.push(
        `${key}${optional ? "?" : ""}: Parameters<typeof core.${name}>[${index}]`,
      )
      values.push(`input.${key}`)
    }
    if (values.length < 2) continue
    lines.push(
      `export function ${name}(input: { ${fields.join("; ")} }) { return core.${name}(${values.join(", ")}) }`,
    )
  }
}
writeFileSync(join(output, "named.ts"), lines.join("\n") + "\n")
