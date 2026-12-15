// Objectif du mois = l'an dernier sur la même période, en ne gardant que les jours où l'on est ouvert cette année.
/**
 * @param refToDate  valeur N-1 du 1er du mois jusqu'au jour affiché (mêmes jours de la semaine)
 * @param rest       jours restants du mois (dates de CETTE année) avec la valeur N-1 correspondante
 * @param isClosed   fermetures exceptionnelles / congés de cette année
 * @param current    valeur réalisée cette année à date
 * @param running    le mois n'est pas terminé
 */
export function monthGoal(refToDate: number, rest: Array<{ day: string; value: number }>, isClosed: (day: string) => boolean, current: number, running: boolean) {
  const open = rest.filter((d) => !isClosed(d.day));
  const restValue = open.reduce((a, d) => a + d.value, 0);
  const goal = Math.round((refToDate + (running ? restValue : 0)) * 100) / 100;
  return {
    goal,
    closedDays: rest.length - open.length,
    projection: running && refToDate > 0 ? Math.round(current + restValue * (current / refToDate)) : undefined,
    pace: goal > 0 ? refToDate / goal : undefined,
  };
}
