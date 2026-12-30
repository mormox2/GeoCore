interface IssueInput {
  readonly input?: unknown;
}

/** Reports `code` when the value is missing; a value of the wrong type keeps Zod's own message. */
export const missingCode = (code: string) => ({
  error: (issue: IssueInput): string | undefined => (issue.input === undefined ? code : undefined),
});

/** Reports `code` when the value has the wrong type; a missing value keeps Zod's own message. */
export const wrongTypeCode = (code: string) => ({
  error: (issue: IssueInput): string | undefined => (issue.input === undefined ? undefined : code),
});
