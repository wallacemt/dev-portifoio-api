export interface BadgeAddRequest {
  title: string;
  description: string;
  imageUrl: string;
  issuer: string;
  issueDate: Date;
  badgeUrl?: string | null;
  ownerId: string;
}

export type BadgeUpdate = Partial<Omit<BadgeAddRequest, "ownerId">>;

export interface Badge {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  issuer: string;
  issueDate: Date;
  badgeUrl?: string | null;
  ownerId: string;
  createdAt: Date;
}
