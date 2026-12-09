/** Kurs progressi — sof funksiya (test qilinadigan). Tugatilgan/umumiy darslardан foiz. */
export function computeProgress(completed: number, total: number): number {
  return total > 0 ? Math.round((completed / total) * 100) : 0;
}
