import { useMediaQuery } from '../shell/useMediaQuery';
import { DialogSurface, type DialogProps } from './Dialog';

export type SheetProps = Omit<DialogProps, 'size'>;

export function Sheet({ isOpen, ...props }: SheetProps) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  return isOpen ? <DialogSurface {...props} sheet={!isDesktop} /> : null;
}
