import type { Anomaly } from '@ips/core';
import { problemCard, type Side } from './problems.js';

function Half({ side, actual }: { side: Side; actual?: boolean }) {
  return (
    <div className={actual ? 'actual' : undefined}>
      <small>{side.heading}</small>
      <b>{side.value}</b>
    </div>
  );
}

export function ProblemList({ anomalies, currency }: { anomalies: Anomaly[]; currency: string | null }) {
  if (anomalies.length === 0) return null;
  return (
    <>
      <h2>{anomalies.length} problem{anomalies.length > 1 ? 's' : ''} to check</h2>
      {anomalies.map((anomaly, index) => {
        const problem = problemCard(anomaly, currency);
        return (
          <section className="problem" key={index}>
            <header>
              <h3>{problem.title}</h3>
              {problem.note && <span className="mute">{problem.note}</span>}
            </header>
            {(problem.expected || problem.actual) && (
              <div className="versus">
                {problem.expected && <Half side={problem.expected} />}
                {problem.actual && <Half side={problem.actual} actual />}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
