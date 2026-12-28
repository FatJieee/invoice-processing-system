import { Icon } from '../components/Icon.js';
import { checkSummary } from './problems.js';

export function Checks({ checks }: { checks: Record<string, string> | null }) {
  const { passed, notChecked } = checkSummary(checks);
  if (passed.length + notChecked.length === 0) return null;
  return (
    <section className="panel pad checks">
      {notChecked.length > 0 && <p className="warning">Not checked: {notChecked.join(', ')}</p>}
      {passed.length > 0 && (
        <>
          <h2>{passed.length} check{passed.length > 1 ? 's' : ''} passed</h2>
          <ul>{passed.map((name) => <li key={name}><Icon name="tick" size={16} />{name}</li>)}</ul>
        </>
      )}
    </section>
  );
}
