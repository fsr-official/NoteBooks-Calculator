import { autocompletion, snippetCompletion } from "@codemirror/autocomplete";
import { StreamLanguage } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { basicSetup, EditorView } from "codemirror";
import type { DslDiagnostic } from "./engine";

const directiveCompletions = [
  snippetCompletion("@curve: y=sin(x)", {
    label: "@curve",
    detail: "expression",
    type: "keyword",
  }),
  snippetCompletion("%view x=(-10,10) y=(-6,6)", {
    label: "%view",
    detail: "set graph bounds",
    type: "keyword",
  }),
  snippetCompletion("%settings degreeMode=true", {
    label: "%settings",
    detail: "set graph options",
    type: "keyword",
  }),
  snippetCompletion("%note hint: Add a short explanation", {
    label: "%note",
    detail: "add a graph note",
    type: "keyword",
  }),
  snippetCompletion("@a [slider=(-10,10,0.1)]: a=1", {
    label: "slider",
    detail: "define a slider",
    type: "keyword",
  }),
  snippetCompletion("@curve [parametricDomain=(0,2\\pi)]: (cos(t),sin(t))", {
    label: "parametric",
    detail: "draw a parametric curve",
    type: "keyword",
  }),
  snippetCompletion("@rose [polarDomain=(0,2\\pi)]: r=2cos(3\\theta)", {
    label: "polar",
    detail: "draw a polar curve",
    type: "keyword",
  }),
];

const attributeCompletions = [
  snippetCompletion("color=#14748a", {
    label: "color",
    detail: "set graph color",
    type: "property",
  }),
  snippetCompletion("lineStyle=dashed", {
    label: "lineStyle",
    detail: "solid, dashed, or dotted",
    type: "property",
  }),
  snippetCompletion("lineWidth=2.5", {
    label: "lineWidth",
    detail: "set line width",
    type: "property",
  }),
  snippetCompletion("hidden=true", {
    label: "hidden",
    detail: "hide the expression",
    type: "property",
  }),
  snippetCompletion("showLabel", {
    label: "showLabel",
    detail: "show an expression label",
    type: "property",
  }),
  snippetCompletion("parametricDomain=(0,2\\pi)", {
    label: "parametricDomain",
    detail: "set a parameter range",
    type: "property",
  }),
  snippetCompletion("polarDomain=(0,2\\pi)", {
    label: "polarDomain",
    detail: "set a polar angle range",
    type: "property",
  }),
];

const dslLanguage = StreamLanguage.define({
  token(stream) {
    if (stream.sol() && stream.match(/\s*\/\/.*/)) return "comment";
    if (stream.sol() && stream.match(/\s*%[A-Za-z][\w-]*/)) return "meta";
    if (stream.sol() && stream.match(/\s*@[A-Za-z_][\w]*/)) return "keyword";
    if (stream.match(/\/\/.*/)) return "comment";
    if (stream.match(/"(?:[^"\\]|\\.)*"/)) return "string";
    if (stream.match(/#[\da-f]{6}\b/i)) return "number";
    if (stream.match(/\b(?:true|false)\b/)) return "bool";
    if (stream.match(/\b(?:color|colour|hidden|lineWidth|lineStyle|slider|showLabel)\b/)) {
      return "propertyName";
    }
    if (stream.match(/[=()[\]{}:,]/)) return "operator";
    stream.next();
    return null;
  },
});

export type DslEditorController = {
  destroy(): void;
  focusDiagnostic(line: number, column: number): void;
  insertSnippet(source: string): void;
  setDiagnostics(diagnostics: DslDiagnostic[]): void;
  setValue(source: string): void;
};

function editorDiagnostics(
  view: EditorView,
  diagnostics: DslDiagnostic[],
  explain: (diagnostic: DslDiagnostic) => string,
): Diagnostic[] {
  return diagnostics
    .filter((diagnostic) =>
      Number.isInteger(diagnostic.line) &&
      diagnostic.line >= 1 &&
      diagnostic.line <= view.state.doc.lines
    )
    .map((diagnostic) => {
      const line = view.state.doc.line(diagnostic.line);
      const from = Math.min(line.from + Math.max(0, diagnostic.col - 1), line.to);
      return {
        from,
        to: Math.min(from + 1, line.to),
        severity: diagnostic.severity === "warning" ? "warning" : "error",
        message: explain(diagnostic),
      };
    });
}

export function createDslEditor(
  parent: HTMLElement,
  initialValue: string,
  onChange: (source: string) => void,
  explain: (diagnostic: DslDiagnostic) => string,
): DslEditorController {
  const view = new EditorView({
    parent,
    doc: initialValue,
    extensions: [
      basicSetup,
      dslLanguage,
      EditorView.lineWrapping,
      autocompletion({
        activateOnTyping: true,
        override: [
          (context) => {
            const line = context.state.doc.lineAt(context.pos);
            const before = context.state.doc.sliceString(line.from, context.pos);
            const attributeWord = context.matchBefore(/[A-Za-z][\w]*$/);
            if (/\[[^\]]*$/.test(before) && attributeWord) {
              return { from: attributeWord.from, options: attributeCompletions };
            }
            const directiveWord = context.matchBefore(/[@%][\w-]*$/);
            if (directiveWord) {
              return { from: directiveWord.from, options: directiveCompletions };
            }
            return null;
          },
        ],
      }),
      lintGutter(),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChange(update.state.doc.toString());
      }),
      EditorView.contentAttributes.of({
        "aria-label": "Desmos DSL source",
        spellcheck: "false",
        autocapitalize: "off",
        autocomplete: "off",
      }),
    ],
  });

  return {
    destroy: () => view.destroy(),
    focusDiagnostic(lineNumber, column) {
      const line = view.state.doc.line(
        Math.min(Math.max(1, lineNumber), view.state.doc.lines),
      );
      const position = Math.min(line.from + Math.max(0, column - 1), line.to);
      view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
      view.focus();
    },
    insertSnippet(source) {
      const selection = view.state.selection.main;
      const document = view.state.doc;
      const needsLeadingSeparator =
        selection.from > 0 && document.sliceString(selection.from - 1, selection.from) !== "\n";
      const needsTrailingSeparator =
        selection.to < document.length && document.sliceString(selection.to, selection.to + 1) !== "\n";
      const prefix = needsLeadingSeparator ? "\n" : "";
      const suffix = needsTrailingSeparator ? "\n" : "";
      const inserted = `${prefix}${source}${suffix}`;
      const cursor = selection.from + prefix.length + source.length;
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: inserted },
        selection: { anchor: cursor },
        scrollIntoView: true,
      });
      view.focus();
    },
    setDiagnostics(diagnostics) {
      view.dispatch(
        setDiagnostics(view.state, editorDiagnostics(view, diagnostics, explain)),
      );
    },
    setValue(source) {
      const current = view.state.doc.toString();
      if (current === source) return;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: source },
        selection: { anchor: source.length },
      });
    },
  };
}
