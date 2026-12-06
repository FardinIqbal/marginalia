export interface ChallengeReport {
  runner: "scripted" | "live"
  question: string
  targetId: string
  cardId: string
}

export interface SocraticRunner {
  name: "scripted" | "live"
  challenge(): Promise<ChallengeReport>
}
