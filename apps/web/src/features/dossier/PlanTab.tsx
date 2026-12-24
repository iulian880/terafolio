import type { ClientData } from '@terafolio/shared';
import { useFound } from '../../lib/found';
import { t } from '../../text/ro';
import { AutoGrowTextarea } from '../../ui';

const plan = t.dossier.plan;
const sections = [
  ['planGoals', plan.goals],
  ['planApproach', plan.approach],
  ['planEvolution', plan.evolution],
  ['planFollowUp', plan.followUp],
] as const;

export function PlanTab({
  data,
  save,
}: {
  data: ClientData;
  save: (patch: Partial<ClientData>) => void;
}) {
  const { mark } = useFound();
  return (
    <div className="tf-dossier-form">
      {sections.map(([key, label]) => (
        <AutoGrowTextarea
          key={key}
          label={label}
          value={data[key]}
          onChange={(value) => save({ [key]: value })}
          mark={mark(key, data[key])}
          ruled
          maxLength={10000}
        />
      ))}
    </div>
  );
}
