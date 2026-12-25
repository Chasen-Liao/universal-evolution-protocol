import type { ReactElement } from 'react';
import { GUIDE_LEAD, GUIDE_STEPS, GUIDE_TARGET_NOTE } from './guide.js';

export interface GuideProps {
  onStart: () => void;
  onSkip: () => void;
}

export default function Guide({ onStart, onSkip }: GuideProps): ReactElement {
  return (
    <div className="modal-guide">
      <p className="guide-lead">{GUIDE_LEAD}</p>
      <p className="guide-note">{GUIDE_TARGET_NOTE}</p>
      <ol className="guide-steps">
        {GUIDE_STEPS.map((step, i) => (
          <li key={step.title}>
            <span className="guide-step-no">{i + 1}</span>
            <div>
              <strong>{step.title}</strong>
              <span>{step.body}</span>
            </div>
          </li>
        ))}
      </ol>
      <p className="guide-reopen">之后可在侧栏「新手引导」里重新打开。</p>
      <div className="modal-actions">
        <button type="button" className="top-btn" onClick={onSkip}>
          跳过，不再提示
        </button>
        <button type="button" className="primary" onClick={onStart}>
          开始第一步
        </button>
      </div>
    </div>
  );
}

