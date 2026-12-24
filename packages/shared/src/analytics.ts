import { z } from 'zod';

// Keep the newest release first. Only these client versions can write metrics.
export const CLIENT_RELEASES = ['20261224a', '20261223a', '20261221b'] as const;
export const RELEASE = CLIENT_RELEASES[0];
export const BROWSER_COUNTERS = ['boot', 'runtime', 'resource', 'promise', 'render'] as const;
export type BrowserCounter = (typeof BROWSER_COUNTERS)[number];
export const FEEDBACK_TOPICS = {
  mobile: 'Lucrul de pe telefon',
  appointments: 'Programările',
  protocol: 'Completarea protocoalelor',
  search: 'Găsirea dosarelor',
  reports: 'Rapoartele',
  sync: 'Sincronizarea între dispozitive',
} as const;
export const FeedbackVote = z
  .object({ topic: z.enum(['mobile', 'appointments', 'protocol', 'search', 'reports', 'sync']) })
  .strict();
export type FeedbackVote = z.infer<typeof FeedbackVote>;
export const FeedbackAvailability = z.object({ available: z.boolean() }).strict();
export const Experiments = z
  .object({
    feedbackPercent: z.number().int().min(0).max(100),
    lineChart: z.boolean(),
    revision: z.number().int().nonnegative().max(2147483646),
  })
  .strict();
export type Experiments = z.infer<typeof Experiments>;
export const DEFAULT_EXPERIMENTS: Experiments = {
  feedbackPercent: 100,
  lineChart: false,
  revision: 0,
};
