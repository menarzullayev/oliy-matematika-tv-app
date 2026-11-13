import { type RawSolution, type Solution, type SolveInput, type SolverProvider, SolverUnavailableError, type Triage } from "./solver";

/** Standart: yoqilmagan. Haqiqiy LLM provayder (kalit kerak) ataylab ulanmagan. */
export class DisabledSolverProvider implements SolverProvider {
  private off(): never {
    throw new SolverUnavailableError("Photo-solve hozircha yoqilmagan");
  }
  triage(_i: SolveInput): Promise<Triage> { return this.off(); }
  solve(_i: SolveInput): Promise<RawSolution> { return this.off(); }
  verify(_i: SolveInput, _s: Solution): Promise<{ agrees: boolean }> { return this.off(); }
}

/** Faqat test/dev (SOLVER_PROVIDER=mock): deterministik, tashqi chaqiruvsiz. Haqiqiy yechim EMAS. */
export class MockSolverProvider implements SolverProvider {
  async triage(): Promise<Triage> { return { kind: "task" }; }
  async solve(): Promise<RawSolution> {
    return { steps: ["[MOCK] 1-qadam", "[MOCK] 2-qadam"], finalAnswer: "[MOCK] 42", topic: "mock" };
  }
  async verify(): Promise<{ agrees: boolean }> { return { agrees: true }; }
}

export function providerFromEnv(): SolverProvider {
  return process.env.SOLVER_PROVIDER === "mock" ? new MockSolverProvider() : new DisabledSolverProvider();
}
