export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          first_name: string | null
          last_name: string | null
          mobile: string | null
          country_code: string | null
          email: string | null
          date_of_birth: string | null
          gender: string | null
          profile_image_url: string | null
          created_at: string | null
          updated_at: string | null
          role: 'customer' | 'admin'
        }
        Insert: {
          id: string
          first_name?: string | null
          last_name?: string | null
          mobile?: string | null
          country_code?: string | null
          email?: string | null
          date_of_birth?: string | null
          gender?: string | null
          profile_image_url?: string | null
          created_at?: string | null
          updated_at?: string | null
          role?: 'customer' | 'admin'
        }
        Update: {
          id?: string
          first_name?: string | null
          last_name?: string | null
          mobile?: string | null
          country_code?: string | null
          email?: string | null
          date_of_birth?: string | null
          gender?: string | null
          profile_image_url?: string | null
          created_at?: string | null
          updated_at?: string | null
          role?: 'customer' | 'admin'
        }
      }
      walkin_customers: {
        Row: {
          id: string
          first_name: string
          last_name: string | null
          mobile: string
          country_code: string | null
          email: string | null
          date_of_birth: string | null
          gender: string | null
          notes: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          first_name: string
          last_name?: string | null
          mobile: string
          country_code?: string | null
          email?: string | null
          date_of_birth?: string | null
          gender?: string | null
          notes?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          first_name?: string
          last_name?: string | null
          mobile?: string
          country_code?: string | null
          email?: string | null
          date_of_birth?: string | null
          gender?: string | null
          notes?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      salons: {
        Row: {
          id: string
          name: string
          rating: number | null
          total_reviews: number | null
          location: string | null
          image_url: string | null
          description: string | null
          footer_description: string | null
          business_hours: Json | null
          additional_info: Json | null
          currency: string | null
          created_at: string | null
          updated_at: string | null
          latitude: number | null
          longitude: number | null
          map_image_urls: Json | null
          deleted_at: string | null
        }
        Insert: {
          id?: string
          name: string
          rating?: number | null
          total_reviews?: number | null
          location?: string | null
          image_url?: string | null
          description?: string | null
          footer_description?: string | null
          business_hours?: Json | null
          additional_info?: Json | null
          currency?: string | null
          created_at?: string | null
          updated_at?: string | null
          latitude?: number | null
          longitude?: number | null
          map_image_urls?: Json | null
          deleted_at?: string | null
        }
        Update: {
          id?: string
          name?: string
          rating?: number | null
          total_reviews?: number | null
          location?: string | null
          image_url?: string | null
          description?: string | null
          footer_description?: string | null
          business_hours?: Json | null
          additional_info?: Json | null
          currency?: string | null
          created_at?: string | null
          updated_at?: string | null
          latitude?: number | null
          longitude?: number | null
          map_image_urls?: Json | null
          deleted_at?: string | null
        }
      }
      service_categories: {
        Row: {
          id: string
          name: string
          description: string | null
          icon: string | null
          sort_order: number | null
          created_at: string | null
        }
        Insert: {
          id?: string
          name: string
          description?: string | null
          icon?: string | null
          sort_order?: number | null
          created_at?: string | null
        }
        Update: {
          id?: string
          name?: string
          description?: string | null
          icon?: string | null
          sort_order?: number | null
          created_at?: string | null
        }
      }
      services: {
        Row: {
          id: string
          name: string
          duration_minutes: number
          price_from: number
          price_to: number | null
          category_id: string | null
          description: string | null
          popularity: number | null
          is_active: boolean | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          name: string
          duration_minutes: number
          price_from: number
          price_to?: number | null
          category_id?: string | null
          description?: string | null
          popularity?: number | null
          is_active?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          name?: string
          duration_minutes?: number
          price_from?: number
          price_to?: number | null
          category_id?: string | null
          description?: string | null
          popularity?: number | null
          is_active?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      professionals: {
        Row: {
          id: string
          name: string
          role: string
          rating: number | null
          image_url: string | null
          bio: string | null
          is_active: boolean | number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          name: string
          role: string
          rating?: number | null
          image_url?: string | null
          bio?: string | null
          is_active?: boolean | number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          name?: string
          role?: string
          rating?: number | null
          image_url?: string | null
          bio?: string | null
          is_active?: boolean | number | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      professional_specializations: {
        Row: {
          id: string
          professional_id: string
          category_id: string
          excluded_service_ids: Json | null
          created_at: string | null
        }
        Insert: {
          id?: string
          professional_id: string
          category_id: string
          excluded_service_ids?: Json | null
          created_at?: string | null
        }
        Update: {
          id?: string
          professional_id?: string
          category_id?: string
          excluded_service_ids?: Json | null
          created_at?: string | null
        }
      }
      work_schedules: {
        Row: {
          id: string
          professional_id: string
          day_of_week: number
          start_time: string
          end_time: string
          is_active: boolean | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          professional_id: string
          day_of_week: number
          start_time: string
          end_time: string
          is_active?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          professional_id?: string
          day_of_week?: number
          start_time?: string
          end_time?: string
          is_active?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      appointments: {
        Row: {
          id: string
          user_id: string | null
          walkin_customer_id: string | null
          professional_id: string | null
          professional_name: string | null
          professional_image: string | null
          salon_id: string | null
          salon_name: string | null
          appointment_date: string
          appointment_time: string
          total_amount: number
          duration_minutes: number
          services: Json
          professional_data: Json | null
          status: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'
          notes: string | null
          walkin_contact: Json | null
          created_at: string | null
          updated_at: string | null
          offer_id: string | null
          group_booking_id: string | null
        }
        Insert: {
          id?: string
          user_id?: string | null
          walkin_customer_id?: string | null
          professional_id?: string | null
          professional_name?: string | null
          professional_image?: string | null
          salon_id?: string | null
          salon_name?: string | null
          appointment_date: string
          appointment_time: string
          total_amount: number
          duration_minutes: number
          services: Json
          professional_data?: Json | null
          status?: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'
          notes?: string | null
          walkin_contact?: Json | null
          created_at?: string | null
          updated_at?: string | null
          offer_id?: string | null
          group_booking_id?: string | null
        }
        Update: {
          id?: string
          user_id?: string | null
          walkin_customer_id?: string | null
          professional_id?: string | null
          professional_name?: string | null
          professional_image?: string | null
          salon_id?: string | null
          salon_name?: string | null
          appointment_date?: string
          appointment_time?: string
          total_amount?: number
          duration_minutes?: number
          services?: Json
          professional_data?: Json | null
          status?: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'
          notes?: string | null
          walkin_contact?: Json | null
          created_at?: string | null
          updated_at?: string | null
          offer_id?: string | null
          group_booking_id?: string | null
        }
      }
      payments: {
        Row: {
          id: string
          appointment_id: string
          amount: number
          payment_method: 'cash' | 'card' | 'online' | 'bank_transfer'
          payment_status: 'pending' | 'paid' | 'failed' | 'refunded'
          transaction_reference: string | null
          payment_date: string | null
          notes: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          appointment_id: string
          amount: number
          payment_method: 'cash' | 'card' | 'online' | 'bank_transfer'
          payment_status?: 'pending' | 'paid' | 'failed' | 'refunded'
          transaction_reference?: string | null
          payment_date?: string | null
          notes?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          appointment_id?: string
          amount?: number
          payment_method?: 'cash' | 'card' | 'online' | 'bank_transfer'
          payment_status?: 'pending' | 'paid' | 'failed' | 'refunded'
          transaction_reference?: string | null
          payment_date?: string | null
          notes?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      cancellation_policies: {
        Row: {
          id: string
          salon_id: string | null
          fee_policy_enabled: boolean | null
          fee_window_hours: number | null
          fee_percentage: number | null
          cutoff_policy_enabled: boolean | null
          cutoff_hours_before: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          salon_id?: string | null
          fee_policy_enabled?: boolean | null
          fee_window_hours?: number | null
          fee_percentage?: number | null
          cutoff_policy_enabled?: boolean | null
          cutoff_hours_before?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          salon_id?: string | null
          fee_policy_enabled?: boolean | null
          fee_window_hours?: number | null
          fee_percentage?: number | null
          cutoff_policy_enabled?: boolean | null
          cutoff_hours_before?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      reschedule_policies: {
        Row: {
          id: string
          salon_id: string | null
          fee_policy_enabled: boolean | null
          fee_window_hours: number | null
          fee_percentage: number | null
          cutoff_policy_enabled: boolean | null
          cutoff_hours_before: number | null
          max_reschedules_enabled: boolean | null
          max_reschedules: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          salon_id?: string | null
          fee_policy_enabled?: boolean | null
          fee_window_hours?: number | null
          fee_percentage?: number | null
          cutoff_policy_enabled?: boolean | null
          cutoff_hours_before?: number | null
          max_reschedules_enabled?: boolean | null
          max_reschedules?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          salon_id?: string | null
          fee_policy_enabled?: boolean | null
          fee_window_hours?: number | null
          fee_percentage?: number | null
          cutoff_policy_enabled?: boolean | null
          cutoff_hours_before?: number | null
          max_reschedules_enabled?: boolean | null
          max_reschedules?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      missed_policies: {
        Row: {
          id: string
          salon_id: string | null
          fee_policy_enabled: boolean | null
          fee_percentage: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          salon_id?: string | null
          fee_policy_enabled?: boolean | null
          fee_percentage?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          salon_id?: string | null
          fee_policy_enabled?: boolean | null
          fee_percentage?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      tax_policies: {
        Row: {
          id: string
          salon_id: string | null
          tax_percentage: number
          tax_enabled: boolean
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          salon_id?: string | null
          tax_percentage?: number
          tax_enabled?: boolean
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          salon_id?: string | null
          tax_percentage?: number
          tax_enabled?: boolean
          created_at?: string | null
          updated_at?: string | null
        }
      }
      reviews: {
        Row: {
          id: string
          user_id: string | null
          walkin_customer_id: string | null
          professional_id: string
          appointment_id: string | null
          rating: number
          review_text: string | null
          reviewer_name: string | null
          reviewer_avatar: string | null
          is_verified: boolean | null
          is_hidden: boolean | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          user_id?: string | null
          walkin_customer_id?: string | null
          professional_id: string
          appointment_id?: string | null
          rating: number
          review_text?: string | null
          reviewer_name?: string | null
          reviewer_avatar?: string | null
          is_verified?: boolean | null
          is_hidden?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          user_id?: string | null
          walkin_customer_id?: string | null
          professional_id?: string
          appointment_id?: string | null
          rating?: number
          review_text?: string | null
          reviewer_name?: string | null
          reviewer_avatar?: string | null
          is_verified?: boolean | null
          is_hidden?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      locations: {
        Row: {
          id: string
          latitude: number
          longitude: number
          created_at: string
        }
        Insert: {
          id?: string
          latitude: number
          longitude: number
          created_at?: string
        }
        Update: {
          id?: string
          latitude?: number
          longitude?: number
          created_at?: string
        }
      }
      support_requests: {
        Row: {
          id: string
          user_id: string | null
          first_name: string | null
          last_name: string | null
          email: string | null
          phone: string | null
          note: string
          status: string | null
          admin_comment: string | null
          created_at: string | null
          updated_at: string | null
          support_number: number | null
          year: number | null
          month: number | null
          reference_id: string | null
          salon_id: string | null
        }
        Insert: {
          id?: string
          user_id?: string | null
          first_name?: string | null
          last_name?: string | null
          email?: string | null
          phone?: string | null
          note: string
          status?: string | null
          admin_comment?: string | null
          created_at?: string | null
          updated_at?: string | null
          support_number?: number | null
          year?: number | null
          month?: number | null
          reference_id?: string | null
          salon_id?: string | null
        }
        Update: {
          id?: string
          user_id?: string | null
          first_name?: string | null
          last_name?: string | null
          email?: string | null
          phone?: string | null
          note?: string
          status?: string | null
          admin_comment?: string | null
          created_at?: string | null
          updated_at?: string | null
          support_number?: number | null
          year?: number | null
          month?: number | null
          reference_id?: string | null
          salon_id?: string | null
        }
      }
      admin_notifications: {
        Row: {
          id: string
          type: string
          title: string
          message: string
          related_id: string | null
          related_type: string | null
          is_read: boolean
          metadata: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          type: string
          title: string
          message: string
          related_id?: string | null
          related_type?: string | null
          is_read?: boolean
          metadata?: Json | null
          created_at?: string
        }
        Update: {
          id?: string
          type?: string
          title?: string
          message?: string
          related_id?: string | null
          related_type?: string | null
          is_read?: boolean
          metadata?: Json | null
          created_at?: string
        }
      }
      appointment_payments: {
        Row: {
          id: string
          appointment_id: string
          user_id: string | null
          payment_type: 'booking_charge' | 'reschedule_fee' | 'cancellation_fee' | 'missed_fee' | 'refund'
          direction: 'charge' | 'refund'
          amount_usd: number
          currency: string
          payment_intent_id: string | null
          refund_id: string | null
          policy_snapshot: Json | null
          meta: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          appointment_id: string
          user_id?: string | null
          payment_type: 'booking_charge' | 'reschedule_fee' | 'cancellation_fee' | 'missed_fee' | 'refund'
          direction: 'charge' | 'refund'
          amount_usd: number
          currency?: string
          payment_intent_id?: string | null
          refund_id?: string | null
          policy_snapshot?: Json | null
          meta?: Json | null
          created_at?: string
        }
        Update: {
          id?: string
          appointment_id?: string
          user_id?: string | null
          payment_type?: 'booking_charge' | 'reschedule_fee' | 'cancellation_fee' | 'missed_fee' | 'refund'
          direction?: 'charge' | 'refund'
          amount_usd?: number
          currency?: string
          payment_intent_id?: string | null
          refund_id?: string | null
          policy_snapshot?: Json | null
          meta?: Json | null
          created_at?: string
        }
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
  }
}

// Helper types for common operations
export type Profile = Database['public']['Tables']['profiles']['Row']
export type WalkinCustomer = Database['public']['Tables']['walkin_customers']['Row']
export type Salon = Database['public']['Tables']['salons']['Row']
export type ServiceCategory = Database['public']['Tables']['service_categories']['Row']
export type Service = Database['public']['Tables']['services']['Row']
export type Professional = Database['public']['Tables']['professionals']['Row']
export type ProfessionalSpecialization = Database['public']['Tables']['professional_specializations']['Row']
export type WorkSchedule = Database['public']['Tables']['work_schedules']['Row']
export type Appointment = Database['public']['Tables']['appointments']['Row']
export type Payment = Database['public']['Tables']['payments']['Row']
export type Review = Database['public']['Tables']['reviews']['Row']

// Insert types
export type ProfileInsert = Database['public']['Tables']['profiles']['Insert']
export type WalkinCustomerInsert = Database['public']['Tables']['walkin_customers']['Insert']
export type SalonInsert = Database['public']['Tables']['salons']['Insert']
export type ServiceCategoryInsert = Database['public']['Tables']['service_categories']['Insert']
export type ServiceInsert = Database['public']['Tables']['services']['Insert']
export type ProfessionalInsert = Database['public']['Tables']['professionals']['Insert']
export type ProfessionalSpecializationInsert = Database['public']['Tables']['professional_specializations']['Insert']
export type WorkScheduleInsert = Database['public']['Tables']['work_schedules']['Insert']
export type AppointmentInsert = Database['public']['Tables']['appointments']['Insert']
export type PaymentInsert = Database['public']['Tables']['payments']['Insert']
export type ReviewInsert = Database['public']['Tables']['reviews']['Insert']

// Update types
export type ProfileUpdate = Database['public']['Tables']['profiles']['Update']
export type WalkinCustomerUpdate = Database['public']['Tables']['walkin_customers']['Update']
export type SalonUpdate = Database['public']['Tables']['salons']['Update']
export type ServiceCategoryUpdate = Database['public']['Tables']['service_categories']['Update']
export type ServiceUpdate = Database['public']['Tables']['services']['Update']
export type ProfessionalUpdate = Database['public']['Tables']['professionals']['Update']
export type ProfessionalSpecializationUpdate = Database['public']['Tables']['professional_specializations']['Update']
export type WorkScheduleUpdate = Database['public']['Tables']['work_schedules']['Update']
export type AppointmentUpdate = Database['public']['Tables']['appointments']['Update']
export type PaymentUpdate = Database['public']['Tables']['payments']['Update']
export type ReviewUpdate = Database['public']['Tables']['reviews']['Update']
export type SupportRequest = Database['public']['Tables']['support_requests']['Row']
export type SupportRequestInsert = Database['public']['Tables']['support_requests']['Insert']
export type SupportRequestUpdate = Database['public']['Tables']['support_requests']['Update']
export type AdminNotification = Database['public']['Tables']['admin_notifications']['Row']
export type AdminNotificationInsert = Database['public']['Tables']['admin_notifications']['Insert']
export type AdminNotificationUpdate = Database['public']['Tables']['admin_notifications']['Update']

// Extended types with relationships
export interface AppointmentWithDetails extends Appointment {
  profiles?: Profile | null
  walkin_customers?: WalkinCustomer | null
  professionals?: Professional | null
  salons?: Salon | null
  payments?: Payment[]
  reviews?: Review[]
  /**
   * API-decorated: how this group is managed.
   * - "all" = hero offer package (cancel/reschedule whole group)
   * - "per_day" = multi-day / by-service non-offer (each visit independent)
   * - null/undefined = not part of a group
   */
  package_manage_mode?: 'all' | 'per_day' | null
  /** Per-service time windows (Together contiguous or By-service gapped). */
  appointment_segments?: Array<{
    id?: string
    appointment_id?: string
    professional_id?: string
    start_time?: string
    end_time?: string
    duration_minutes?: number
    appointment_date?: string
  }> | null
}

export interface ProfessionalWithDetails extends Professional {
  professional_specializations?: ProfessionalSpecialization[]
  service_categories?: ServiceCategory[]
  work_schedules?: WorkSchedule[]
  reviews?: Review[]
}

export interface ServiceWithDetails extends Service {
  service_categories?: ServiceCategory | null
}

export interface PaymentWithDetails extends Payment {
  appointments?: AppointmentWithDetails | null
}

export interface ReviewWithDetails extends Review {
  profiles?: Profile | null
  walkin_customers?: WalkinCustomer | null
  professionals?: Professional | null
  appointments?: Appointment | null
}

// Business hours type
export interface BusinessHours {
  monday?: { open: string; close: string }
  tuesday?: { open: string; close: string }
  wednesday?: { open: string; close: string }
  thursday?: { open: string; close: string }
  friday?: { open: string; close: string }
  saturday?: { open: string; close: string }
  sunday?: { open: string; close: string }
}

// Services JSON type for appointments
export interface AppointmentServices {
  service_id: string
  service_name: string
  price: number
  duration_minutes: number
  professional_id?: string
  professional_name?: string
  scheduled_start_time?: string
  scheduled_end_time?: string
  scheduled_date?: string
  selectedProfessional?: {
    id: string
    name: string
    role?: string
    image?: string | null
    rating?: number
    specializations?: any[]
  }
}

// Professional data JSON type for appointments
export interface ProfessionalData {
  primary: {
    id: string
    name: string
    role?: string
    image?: string | null
    rating?: number | null
    specializations?: string[]
  }
  original?: ProfessionalData['primary']
  professionals?: ProfessionalData['primary'][]
  professionalIds?: string[]
}