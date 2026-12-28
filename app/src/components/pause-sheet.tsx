import type { ReactNode } from 'react';

import { Chip, Note, Row, Sheet } from '@/components/ui';
import { PAUSES, pauseTag } from '@/lib/script';

type Props = {
  /** The pause as it is written now, if there is one. */
  current?: string;
  onPick: (tag: string) => void;
  onClose: () => void;
  children?: ReactNode;
};

export function PauseSheet({ current, onPick, onClose, children }: Props) {
  return (
    <Sheet title="How long should the silence be?" onClose={onClose}>
      <Row>
        {PAUSES.map((seconds) => (
          <Chip
            key={seconds}
            title={`${seconds} s`}
            label={`${seconds} seconds`}
            selected={current === pauseTag(seconds)}
            onPress={() => onPick(pauseTag(seconds))}
          />
        ))}
      </Row>
      <Note>{`You can also type any other length up to 10 seconds in the text, such as \u2068${pauseTag(0.7)}\u2069.`}</Note>
      {children}
    </Sheet>
  );
}
