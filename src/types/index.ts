export type EventPriority = "LOW" | "MEDIUM" | "HIGH";
export type EventStatus = "UPCOMING" | "COMPLETED";

export type CountdownEvent = {
  id: string;
  title: string;
  description?: string | null;
  targetDate: string;
  category: string;
  priority: EventPriority;
  color: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateEventInput = Omit<CountdownEvent, "id" | "createdAt" | "updatedAt">;
export type UpdateEventInput = Partial<CreateEventInput>;
