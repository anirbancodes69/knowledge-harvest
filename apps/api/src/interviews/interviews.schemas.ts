import { z } from "zod";

export const turnSchema = z.object({ content: z.string().trim().min(1, "Answer cannot be empty").max(8000) });
export type TurnDto = z.infer<typeof turnSchema>;
