export type FormatCommand = 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'insertUnorderedList' | 'insertOrderedList';

export type BlockType = 'p' | 'h3';

export type InlineTag = 'u' | 's' | 'strong';

/** Граница блока и, для обычного абзаца, точка внутри него. */
export interface AttachmentPosition {
  before: ChildNode | null;
  point?: { paragraph: HTMLParagraphElement; node: Node; offset: number };
}

/** Кусок текста внутри выделения. */
export interface TextPiece {
  node: Text;
  start: number;
  end: number;
}
