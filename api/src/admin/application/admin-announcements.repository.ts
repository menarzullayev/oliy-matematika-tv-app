/** Port of the admin announcements (one method per query of the old code). */

export const ADMIN_ANNOUNCEMENTS_REPOSITORY = Symbol("ADMIN_ANNOUNCEMENTS_REPOSITORY");

export interface AnnouncementListRow {
  id: string;
  isActive: boolean;
  order: number;
  startsAt: Date | null;
  endsAt: Date | null;
  translations: { lang: string; title: string; body: string | null }[];
}

export interface AnnouncementInput {
  order: number;
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  translations: { lang: string; title: string; body: string | null }[];
}

export interface AnnouncementUpdate {
  order?: number;
  isActive?: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
}

export interface AdminAnnouncementsRepository {
  listAnnouncements(): Promise<AnnouncementListRow[]>;
  createAnnouncement(input: AnnouncementInput): Promise<{ id: string }>;
  findActiveAnnouncement(id: string): Promise<{ id: string } | null>;
  updateAnnouncement(id: string, data: AnnouncementUpdate): Promise<void>;
  upsertAnnouncementTranslation(
    id: string,
    t: { lang: string; title: string; body: string | null },
  ): Promise<void>;
  softDeleteAnnouncement(id: string): Promise<void>;
}
