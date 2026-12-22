import { inflateSync } from 'node:zlib';
import { isValidElement, type ReactElement, type ReactNode } from 'react';

/** Collects every literal string rendered by a react-pdf tree. */
export function texts(node: ReactNode): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (typeof el.type === 'function') return texts((el.type as (p: unknown) => ReactNode)(el.props));
  return texts(el.props.children);
}

/** The drawing commands of each page. */
export async function pageCommands(blob: Blob): Promise<string[]> {
  const pages: string[] = [];
  const file = Buffer.from(await blob.arrayBuffer()).toString('latin1');
  for (const [, stream = ''] of file.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    if (stream.startsWith('\xff\xd8')) continue;
    const commands = inflateSync(Buffer.from(stream, 'latin1')).toString('latin1');
    if (commands.includes('BT\n')) pages.push(commands);
  }
  return pages;
}

/**
 * The size of every text on a page and its distance from the top, in points. The tree is not
 * enough: react-pdf can drop a line that does not fit its box, or place it outside the paper.
 */
export function placedTexts(commands: string): { size: number; top: number }[] {
  const found: { size: number; top: number }[] = [];
  const saved: [number, number][] = [];
  let [scale, shift] = [1, 0];
  let [size, baseline] = [0, 0];
  for (const command of commands.split('\n')) {
    const words = command.split(' ');
    const operator = words.at(-1);
    const number = (index: number) => Number(words[index]);
    if (operator === 'q') saved.push([scale, shift]);
    else if (operator === 'Q') [scale, shift] = saved.pop() ?? [1, 0];
    else if (operator === 'cm') [scale, shift] = [number(3) * scale, number(5) * scale + shift];
    else if (operator === 'Tm') baseline = number(5) * scale + shift;
    else if (operator === 'Tf') size = number(1);
    else if (operator === 'TJ') found.push({ size, top: 841.89 - baseline });
  }
  return found;
}
