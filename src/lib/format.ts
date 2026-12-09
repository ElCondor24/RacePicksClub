export function raceHeadline(race: {
  raceDate: string;
  venue: string;
  raceNumber: string;
  title: string;
  distance: string;
  startAt: string;
}): string {
  const left = [race.raceDate, `${race.venue}${race.raceNumber}`, race.title].filter(Boolean).join(" ");
  const right = [race.distance, race.startAt].filter(Boolean).join(" / ");
  return right ? `${left}（${right}）` : left;
}
