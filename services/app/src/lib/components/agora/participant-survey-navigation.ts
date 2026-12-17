export interface ParticipantSurveyVisitMarker {
  token: string;
  action?: string;
}

/** Navigation owns only opaque visit markers, never survey or verification data. */
export interface ParticipantSurveyNavigation {
  readonly entry: ParticipantSurveyVisitMarker | undefined;
  enter: (options: {
    marker: ParticipantSurveyVisitMarker;
    replace: boolean;
  }) => void | Promise<void>;
  back: (steps: number) => void;
}
