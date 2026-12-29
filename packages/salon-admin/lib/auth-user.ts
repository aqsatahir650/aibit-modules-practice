export type AuthUser = {
  id: string;
  email: string | null;
  phone?: string | null;
  user_metadata?: {
    full_name?: string;
    first_name?: string;
    last_name?: string;
    avatar_url?: string | null;
  };
};

export type AdminActor = {
  userId: string;
  email: string;
  role: string;
  adminType: 'super_admin' | 'admin' | 'moderator' | null;
  salonId: string | null;
  audience: string;
  accountStatus: string;
};
