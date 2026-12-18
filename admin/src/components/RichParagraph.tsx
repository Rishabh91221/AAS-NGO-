import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Extension } from '@tiptap/core';

/** One run of text. Bold and italic are the only formats the site supports. The server re-checks every span. */
export interface RichSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/** Enter inserts a line break, not a new paragraph, so the block stays one paragraph. */
const SingleParagraph = Extension.create({
  name: 'singleParagraph',
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.setHardBreak(),
    };
  },
});

// Only bold and italic are kept. Every other formatting option is switched off.
const EXTENSIONS = [
  StarterKit.configure({
    heading: false,
    blockquote: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    codeBlock: false,
    code: false,
    horizontalRule: false,
    strike: false,
    dropcursor: false,
    gapcursor: false,
  }),
  SingleParagraph,
];

export function spansToDoc(spans: RichSpan[]): JSONContent {
  const content: JSONContent[] = [];
  for (const span of spans) {
    const marks: { type: string }[] = [];
    if (span.bold) marks.push({ type: 'bold' });
    if (span.italic) marks.push({ type: 'italic' });
    span.text.split('\n').forEach((piece, index) => {
      if (index > 0) content.push({ type: 'hardBreak' });
      if (piece) content.push({ type: 'text', text: piece, ...(marks.length ? { marks } : {}) });
    });
  }
  return { type: 'doc', content: [{ type: 'paragraph', content }] };
}

export function docToSpans(doc: JSONContent): RichSpan[] {
  const out: RichSpan[] = [];
  const push = (text: string, bold: boolean, italic: boolean) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && !!last.bold === bold && !!last.italic === italic) {
      last.text += text;
    } else {
      out.push({ text, ...(bold ? { bold: true } : {}), ...(italic ? { italic: true } : {}) });
    }
  };
  (doc.content ?? []).forEach((paragraph, p) => {
    if (p > 0) push('\n', false, false);
    for (const child of paragraph.content ?? []) {
      if (child.type === 'hardBreak') {
        push('\n', false, false);
      } else if (child.type === 'text' && child.text) {
        const marks = (child.marks ?? []).map((m) => m.type);
        push(child.text, marks.includes('bold'), marks.includes('italic'));
      }
    }
  });
  return out;
}

/** The plain text of a block, used for previews and for the server's fallback text. */
export const spansText = (spans: RichSpan[]) => spans.map((s) => s.text).join('');

export function RichParagraph({ spans, onChange }: { spans: RichSpan[]; onChange: (spans: RichSpan[]) => void }) {
  const editor = useEditor({
    extensions: EXTENSIONS,
    // The editor's base rules live in admin.css; its default runtime <style> injection is blocked by the content security policy.
    injectCSS: false,
    content: spansToDoc(spans),
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { class: 'rich-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Paragraph text' },
    },
    onUpdate: ({ editor: e }) => onChange(docToSpans(e.getJSON())),
  });

  // When the page changes from outside (undo, redo, another block), show that text in the editor.
  useEffect(() => {
    if (!editor) return;
    const current = JSON.stringify(docToSpans(editor.getJSON()));
    if (current !== JSON.stringify(spans)) editor.commands.setContent(spansToDoc(spans), { emitUpdate: false });
  }, [spans, editor]);

  if (!editor) return null;

  return (
    <div className="rich-field">
      <div role="toolbar" aria-label="Text formatting" className="rich-toolbar">
        <button
          type="button"
          className="ghost small"
          aria-label="Bold"
          aria-pressed={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          B
        </button>
        <button
          type="button"
          className="ghost small"
          aria-label="Italic"
          aria-pressed={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          I
        </button>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}

/** Renders spans as React nodes for previews. Only fixed tags are produced, so no markup from the text is interpreted. */
export function SpanNodes({ spans }: { spans: RichSpan[] }) {
  return (
    <>
      {spans.map((span, i) => {
        const lines = span.text.split('\n');
        let node: ReactNode = lines.map((line, j) => (
          <span key={j}>
            {j > 0 && <br />}
            {line}
          </span>
        ));
        if (span.italic) node = <em>{node}</em>;
        if (span.bold) node = <strong>{node}</strong>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}
