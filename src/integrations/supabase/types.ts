export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      active_sessions: {
        Row: {
          auth_session_id: string | null
          browser: string | null
          created_at: string
          device: string | null
          id: string
          ip_address: string | null
          last_active_at: string
          location: string | null
          session_token: string
          terminated_at: string | null
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_session_id?: string | null
          browser?: string | null
          created_at?: string
          device?: string | null
          id?: string
          ip_address?: string | null
          last_active_at?: string
          location?: string | null
          session_token: string
          terminated_at?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth_session_id?: string | null
          browser?: string | null
          created_at?: string
          device?: string | null
          id?: string
          ip_address?: string | null
          last_active_at?: string
          location?: string | null
          session_token?: string
          terminated_at?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      auth_logs: {
        Row: {
          action: string
          browser: string | null
          created_at: string
          device: string | null
          email: string | null
          id: string
          ip_address: string | null
          location: string | null
          metadata: Json | null
          session_id: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          browser?: string | null
          created_at?: string
          device?: string | null
          email?: string | null
          id?: string
          ip_address?: string | null
          location?: string | null
          metadata?: Json | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          browser?: string | null
          created_at?: string
          device?: string | null
          email?: string | null
          id?: string
          ip_address?: string | null
          location?: string | null
          metadata?: Json | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      business_contacts: {
        Row: {
          business_type: string
          collected_on: string | null
          company_name: string
          contact_name: string | null
          created_at: string
          created_by: string | null
          email: string
          id: string
          notes: string | null
          phone: string | null
          source: string | null
          unsubscribed_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_type?: string
          collected_on?: string | null
          company_name: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email: string
          id?: string
          notes?: string | null
          phone?: string | null
          source?: string | null
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Update: {
          business_type?: string
          collected_on?: string | null
          company_name?: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string
          id?: string
          notes?: string | null
          phone?: string | null
          source?: string | null
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      business_settings: {
        Row: {
          address: string | null
          business_name: string
          city: string | null
          country: string | null
          created_at: string
          currency: string
          delivery_fee: number
          email: string | null
          free_delivery_from: number | null
          id: string
          logo_url: string | null
          loyalty_points_rate: number
          loyalty_redemption_rate: number
          loyalty_tiers: Json | null
          opening_hours: Json | null
          pay_code: string
          pay_code_name: string
          phone: string | null
          receipt_footer: string | null
          receipt_header: string | null
          receipt_logo_url: string | null
          referral_points_enabled: boolean
          referral_points_percent: number
          shop_enabled: boolean
          smtp_host: string | null
          smtp_port: number | null
          smtp_user: string | null
          tagline: string | null
          tin: string | null
          updated_at: string
          vat_percentage: number
          vouchers_enabled: boolean
          whatsapp_number: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          business_name?: string
          city?: string | null
          country?: string | null
          created_at?: string
          currency?: string
          delivery_fee?: number
          email?: string | null
          free_delivery_from?: number | null
          id?: string
          logo_url?: string | null
          loyalty_points_rate?: number
          loyalty_redemption_rate?: number
          loyalty_tiers?: Json | null
          opening_hours?: Json | null
          pay_code?: string
          pay_code_name?: string
          phone?: string | null
          receipt_footer?: string | null
          receipt_header?: string | null
          receipt_logo_url?: string | null
          referral_points_enabled?: boolean
          referral_points_percent?: number
          shop_enabled?: boolean
          smtp_host?: string | null
          smtp_port?: number | null
          smtp_user?: string | null
          tagline?: string | null
          tin?: string | null
          updated_at?: string
          vat_percentage?: number
          vouchers_enabled?: boolean
          whatsapp_number?: string | null
        }
        Update: {
          address?: string | null
          business_name?: string
          city?: string | null
          country?: string | null
          created_at?: string
          currency?: string
          delivery_fee?: number
          email?: string | null
          free_delivery_from?: number | null
          id?: string
          logo_url?: string | null
          loyalty_points_rate?: number
          loyalty_redemption_rate?: number
          loyalty_tiers?: Json | null
          opening_hours?: Json | null
          pay_code?: string
          pay_code_name?: string
          phone?: string | null
          receipt_footer?: string | null
          receipt_header?: string | null
          receipt_logo_url?: string | null
          referral_points_enabled?: boolean
          referral_points_percent?: number
          shop_enabled?: boolean
          smtp_host?: string | null
          smtp_port?: number | null
          smtp_user?: string | null
          tagline?: string | null
          tin?: string | null
          updated_at?: string
          vat_percentage?: number
          vouchers_enabled?: boolean
          whatsapp_number?: string | null
        }
        Relationships: []
      }
      calendar_events: {
        Row: {
          all_day: boolean
          assigned_to: string | null
          attachments: string[]
          color: string
          created_at: string
          created_by: string | null
          description: string | null
          done_dates: string[]
          end_date: string | null
          end_time: string | null
          event_type: Database["public"]["Enums"]["calendar_event_type"]
          for_team: boolean
          id: string
          is_recurring: boolean
          is_system: boolean
          linked_entity_id: string | null
          linked_entity_type: string | null
          notes: string | null
          priority: Database["public"]["Enums"]["calendar_priority"]
          recurrence_count: number | null
          recurrence_days_of_week: number[]
          recurrence_end_date: string | null
          recurrence_interval: number
          recurrence_rule:
            | Database["public"]["Enums"]["calendar_recurrence"]
            | null
          reminder_minutes_before: number | null
          reminder_notified_at: string | null
          reminder_notified_for: string | null
          skipped_dates: string[]
          start_date: string
          start_time: string | null
          status: Database["public"]["Enums"]["calendar_event_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          all_day?: boolean
          assigned_to?: string | null
          attachments?: string[]
          color?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          done_dates?: string[]
          end_date?: string | null
          end_time?: string | null
          event_type?: Database["public"]["Enums"]["calendar_event_type"]
          for_team?: boolean
          id?: string
          is_recurring?: boolean
          is_system?: boolean
          linked_entity_id?: string | null
          linked_entity_type?: string | null
          notes?: string | null
          priority?: Database["public"]["Enums"]["calendar_priority"]
          recurrence_count?: number | null
          recurrence_days_of_week?: number[]
          recurrence_end_date?: string | null
          recurrence_interval?: number
          recurrence_rule?:
            | Database["public"]["Enums"]["calendar_recurrence"]
            | null
          reminder_minutes_before?: number | null
          reminder_notified_at?: string | null
          reminder_notified_for?: string | null
          skipped_dates?: string[]
          start_date: string
          start_time?: string | null
          status?: Database["public"]["Enums"]["calendar_event_status"]
          title: string
          updated_at?: string
        }
        Update: {
          all_day?: boolean
          assigned_to?: string | null
          attachments?: string[]
          color?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          done_dates?: string[]
          end_date?: string | null
          end_time?: string | null
          event_type?: Database["public"]["Enums"]["calendar_event_type"]
          for_team?: boolean
          id?: string
          is_recurring?: boolean
          is_system?: boolean
          linked_entity_id?: string | null
          linked_entity_type?: string | null
          notes?: string | null
          priority?: Database["public"]["Enums"]["calendar_priority"]
          recurrence_count?: number | null
          recurrence_days_of_week?: number[]
          recurrence_end_date?: string | null
          recurrence_interval?: number
          recurrence_rule?:
            | Database["public"]["Enums"]["calendar_recurrence"]
            | null
          reminder_minutes_before?: number | null
          reminder_notified_at?: string | null
          reminder_notified_for?: string | null
          skipped_dates?: string[]
          start_date?: string
          start_time?: string | null
          status?: Database["public"]["Enums"]["calendar_event_status"]
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      calendar_tasks: {
        Row: {
          assigned_to: string | null
          category: Database["public"]["Enums"]["calendar_task_category"]
          completed_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_date: string | null
          due_time: string | null
          for_team: boolean
          id: string
          is_recurring: boolean
          linked_event_id: string | null
          priority: Database["public"]["Enums"]["calendar_priority"]
          recurrence_end_date: string | null
          recurrence_interval: number
          recurrence_rule:
            | Database["public"]["Enums"]["calendar_recurrence"]
            | null
          reminder_minutes_before: number | null
          reminder_notified_at: string | null
          status: Database["public"]["Enums"]["calendar_task_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          category?: Database["public"]["Enums"]["calendar_task_category"]
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          due_time?: string | null
          for_team?: boolean
          id?: string
          is_recurring?: boolean
          linked_event_id?: string | null
          priority?: Database["public"]["Enums"]["calendar_priority"]
          recurrence_end_date?: string | null
          recurrence_interval?: number
          recurrence_rule?:
            | Database["public"]["Enums"]["calendar_recurrence"]
            | null
          reminder_minutes_before?: number | null
          reminder_notified_at?: string | null
          status?: Database["public"]["Enums"]["calendar_task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          category?: Database["public"]["Enums"]["calendar_task_category"]
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          due_time?: string | null
          for_team?: boolean
          id?: string
          is_recurring?: boolean
          linked_event_id?: string | null
          priority?: Database["public"]["Enums"]["calendar_priority"]
          recurrence_end_date?: string | null
          recurrence_interval?: number
          recurrence_rule?:
            | Database["public"]["Enums"]["calendar_recurrence"]
            | null
          reminder_minutes_before?: number | null
          reminder_notified_at?: string | null
          status?: Database["public"]["Enums"]["calendar_task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_tasks_linked_event_id_fkey"
            columns: ["linked_event_id"]
            isOneToOne: false
            referencedRelation: "calendar_events"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_recipients: {
        Row: {
          business_contact_id: string | null
          campaign_id: string
          claimed_at: string | null
          company_name: string | null
          created_at: string
          email: string
          error: string | null
          first_opened_at: string | null
          greeting_name: string | null
          id: string
          last_opened_at: string | null
          open_count: number
          quote_invoice_id: string | null
          quote_requested_at: string | null
          sent_at: string | null
          status: string
          token: string
        }
        ComputedFields: never
        Insert: {
          business_contact_id?: string | null
          campaign_id: string
          claimed_at?: string | null
          company_name?: string | null
          created_at?: string
          email: string
          error?: string | null
          first_opened_at?: string | null
          greeting_name?: string | null
          id?: string
          last_opened_at?: string | null
          open_count?: number
          quote_invoice_id?: string | null
          quote_requested_at?: string | null
          sent_at?: string | null
          status?: string
          token?: string
        }
        Update: {
          business_contact_id?: string | null
          campaign_id?: string
          claimed_at?: string | null
          company_name?: string | null
          created_at?: string
          email?: string
          error?: string | null
          first_opened_at?: string | null
          greeting_name?: string | null
          id?: string
          last_opened_at?: string | null
          open_count?: number
          quote_invoice_id?: string | null
          quote_requested_at?: string | null
          sent_at?: string | null
          status?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_recipients_business_contact_id_fkey"
            columns: ["business_contact_id"]
            isOneToOne: false
            referencedRelation: "business_contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_recipients_quote_invoice_id_fkey"
            columns: ["quote_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          audience: string
          catalogue_title: string | null
          created_at: string
          created_by: string | null
          discount_percent: number
          id: string
          include_catalogue: boolean
          message: string
          name: string
          price_mode: string
          product_ids: string[]
          sent_at: string | null
          status: string
          subject: string
          team_updates: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience?: string
          catalogue_title?: string | null
          created_at?: string
          created_by?: string | null
          discount_percent?: number
          id?: string
          include_catalogue?: boolean
          message?: string
          name: string
          price_mode?: string
          product_ids?: string[]
          sent_at?: string | null
          status?: string
          subject: string
          team_updates?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          audience?: string
          catalogue_title?: string | null
          created_at?: string
          created_by?: string | null
          discount_percent?: number
          id?: string
          include_catalogue?: boolean
          message?: string
          name?: string
          price_mode?: string
          product_ids?: string[]
          sent_at?: string | null
          status?: string
          subject?: string
          team_updates?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      cart_items: {
        Row: {
          created_at: string
          id: string
          product_id: string
          quantity: number
          updated_at: string
          user_id: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_id: string
          quantity?: number
          updated_at?: string
          user_id: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string
          quantity?: number
          updated_at?: string
          user_id?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cart_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean
          name: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      contact_submissions: {
        Row: {
          created_at: string
          email: string
          id: string
          is_read: boolean
          message: string
          name: string
          phone: string | null
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          is_read?: boolean
          message: string
          name: string
          phone?: string | null
          subject?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          is_read?: boolean
          message?: string
          name?: string
          phone?: string | null
          subject?: string | null
        }
        Relationships: []
      }
      contacts: {
        Row: {
          city: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          notes: string | null
          phone: string | null
          shipping_address: string | null
          source: string
          tin: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          notes?: string | null
          phone?: string | null
          shipping_address?: string | null
          source?: string
          tin?: string | null
          updated_at?: string
        }
        Update: {
          city?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          notes?: string | null
          phone?: string | null
          shipping_address?: string | null
          source?: string
          tin?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      creative_assets: {
        Row: {
          asset_type: string
          caption: string | null
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          download_count: number
          id: string
          planned_for: string | null
          platform_format: string | null
          posted_at: string | null
          posted_on: string[]
          product_id: string | null
          status: string | null
          style_variant: string | null
          template_key: string | null
          thumbnail: string | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_type: string
          caption?: string | null
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          download_count?: number
          id?: string
          planned_for?: string | null
          platform_format?: string | null
          posted_at?: string | null
          posted_on?: string[]
          product_id?: string | null
          status?: string | null
          style_variant?: string | null
          template_key?: string | null
          thumbnail?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          asset_type?: string
          caption?: string | null
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          download_count?: number
          id?: string
          planned_for?: string | null
          platform_format?: string | null
          posted_at?: string | null
          posted_on?: string[]
          product_id?: string | null
          status?: string | null
          style_variant?: string | null
          template_key?: string | null
          thumbnail?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      creative_performance: {
        Row: {
          asset_id: string
          comments: number
          created_at: string
          created_by: string | null
          id: string
          likes: number
          notes: string | null
          platform: string
          posted_at: string | null
          sales_attributed: number
          shares: number
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          comments?: number
          created_at?: string
          created_by?: string | null
          id?: string
          likes?: number
          notes?: string | null
          platform: string
          posted_at?: string | null
          sales_attributed?: number
          shares?: number
        }
        Update: {
          asset_id?: string
          comments?: number
          created_at?: string
          created_by?: string | null
          id?: string
          likes?: number
          notes?: string | null
          platform?: string
          posted_at?: string | null
          sales_attributed?: number
          shares?: number
        }
        Relationships: [
          {
            foreignKeyName: "creative_performance_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "creative_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_followups: {
        Row: {
          batch_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          new_due: string | null
          order_id: string
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          new_due?: string | null
          order_id: string
        }
        Update: {
          batch_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          new_due?: string | null
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_followups_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_limits: {
        Row: {
          customer_key: string
          customer_name: string | null
          max_owed: number
          set_at: string
          set_by: string | null
        }
        ComputedFields: never
        Insert: {
          customer_key: string
          customer_name?: string | null
          max_owed: number
          set_at?: string
          set_by?: string | null
        }
        Update: {
          customer_key?: string
          customer_name?: string | null
          max_owed?: number
          set_at?: string
          set_by?: string | null
        }
        Relationships: []
      }
      credit_payments: {
        Row: {
          amount: number
          batch_id: string | null
          created_at: string
          id: string
          note: string | null
          order_id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          received_by: string | null
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          batch_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          order_id: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          received_by?: string | null
          reference?: string | null
        }
        Update: {
          amount?: number
          batch_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          order_id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          received_by?: string | null
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "credit_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_payments_removed: {
        Row: {
          amount: number
          batch_id: string | null
          id: string
          note: string | null
          order_id: string
          payment_method: string
          reason: string
          received_at: string
          received_by: string | null
          reference: string | null
          removed_at: string
          removed_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          batch_id?: string | null
          id: string
          note?: string | null
          order_id: string
          payment_method: string
          reason: string
          received_at: string
          received_by?: string | null
          reference?: string | null
          removed_at?: string
          removed_by?: string | null
        }
        Update: {
          amount?: number
          batch_id?: string | null
          id?: string
          note?: string | null
          order_id?: string
          payment_method?: string
          reason?: string
          received_at?: string
          received_by?: string | null
          reference?: string | null
          removed_at?: string
          removed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "credit_payments_removed_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      document_links: {
        Row: {
          first_opened_at: string | null
          id: string | null
          invoice_id: string
          last_opened_at: string | null
          reminded_at: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          first_opened_at?: string | null
          id?: string | null
          invoice_id: string
          last_opened_at?: string | null
          reminded_at?: string | null
          token?: string
        }
        Update: {
          first_opened_at?: string | null
          id?: string | null
          invoice_id?: string
          last_opened_at?: string | null
          reminded_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_links_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: true
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      drive_runs: {
        Row: {
          automatic: boolean
          created_at: string
          detail: string | null
          file_url: string | null
          finished_at: string | null
          id: string
          kind: string
          row_count: number | null
          size_bytes: number | null
          status: string
        }
        ComputedFields: never
        Insert: {
          automatic?: boolean
          created_at?: string
          detail?: string | null
          file_url?: string | null
          finished_at?: string | null
          id?: string
          kind: string
          row_count?: number | null
          size_bytes?: number | null
          status?: string
        }
        Update: {
          automatic?: boolean
          created_at?: string
          detail?: string | null
          file_url?: string | null
          finished_at?: string | null
          id?: string
          kind?: string
          row_count?: number | null
          size_bytes?: number | null
          status?: string
        }
        Relationships: []
      }
      egift_events: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          new_end: string | null
          note: string | null
          ok: boolean
          old_end: string | null
          sent_to: string | null
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          new_end?: string | null
          note?: string | null
          ok?: boolean
          old_end?: string | null
          sent_to?: string | null
          voucher_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          new_end?: string | null
          note?: string | null
          ok?: boolean
          old_end?: string | null
          sent_to?: string | null
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "egift_events_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "gift_vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_bills: {
        Row: {
          amount: number | null
          category: string
          created_at: string
          created_by: string | null
          first_due: string
          id: string
          location_id: string | null
          name: string
          next_due: string
          paid_to: string | null
          payment_method: string | null
          remind_days: number
          repeats: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          category: string
          created_at?: string
          created_by?: string | null
          first_due: string
          id?: string
          location_id?: string | null
          name: string
          next_due: string
          paid_to?: string | null
          payment_method?: string | null
          remind_days?: number
          repeats?: string
          updated_at?: string
        }
        Update: {
          amount?: number | null
          category?: string
          created_at?: string
          created_by?: string | null
          first_due?: string
          id?: string
          location_id?: string | null
          name?: string
          next_due?: string
          paid_to?: string | null
          payment_method?: string | null
          remind_days?: number
          repeats?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_bills_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_budgets: {
        Row: {
          amount: number
          category: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          updated_at?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          bill_due: string | null
          bill_id: string | null
          category: string
          closing_id: string | null
          created_at: string
          created_by: string | null
          currency: string | null
          description: string | null
          expense_date: string
          foreign_amount: number | null
          from_drawer: boolean
          id: string
          location_id: string | null
          own_rate: boolean | null
          paid_to: string | null
          payment_method: string | null
          receipt_drive_file_id: string | null
          receipt_url: string | null
          shipment_id: string | null
          shipment_part: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          bill_due?: string | null
          bill_id?: string | null
          category: string
          closing_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          description?: string | null
          expense_date?: string
          foreign_amount?: number | null
          from_drawer?: boolean
          id?: string
          location_id?: string | null
          own_rate?: boolean | null
          paid_to?: string | null
          payment_method?: string | null
          receipt_drive_file_id?: string | null
          receipt_url?: string | null
          shipment_id?: string | null
          shipment_part?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          bill_due?: string | null
          bill_id?: string | null
          category?: string
          closing_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          description?: string | null
          expense_date?: string
          foreign_amount?: number | null
          from_drawer?: boolean
          id?: string
          location_id?: string | null
          own_rate?: boolean | null
          paid_to?: string | null
          payment_method?: string | null
          receipt_drive_file_id?: string | null
          receipt_url?: string | null
          shipment_id?: string | null
          shipment_part?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "expense_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "pos_day_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      gift_vouchers: {
        Row: {
          amount: number
          balance: number
          buyer_email: string | null
          buyer_name: string
          buyer_phone: string | null
          code: string
          created_at: string
          expires_at: string
          id: string
          payment_approved: boolean
          payment_approved_at: string | null
          payment_approved_by: string | null
          payment_method: string
          payment_reference: string | null
          payment_status: string
          personal_message: string | null
          purchase_emailed_at: string | null
          recipient_email: string | null
          recipient_name: string
          recipient_phone: string | null
          refused_at: string | null
          refused_by: string | null
          refused_reason: string | null
          reminded_at: string | null
          sold_location_id: string | null
          status: string
          to_send: boolean
          updated_at: string
          view_key: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance: number
          buyer_email?: string | null
          buyer_name: string
          buyer_phone?: string | null
          code: string
          created_at?: string
          expires_at: string
          id?: string
          payment_approved?: boolean
          payment_approved_at?: string | null
          payment_approved_by?: string | null
          payment_method: string
          payment_reference?: string | null
          payment_status?: string
          personal_message?: string | null
          purchase_emailed_at?: string | null
          recipient_email?: string | null
          recipient_name: string
          recipient_phone?: string | null
          refused_at?: string | null
          refused_by?: string | null
          refused_reason?: string | null
          reminded_at?: string | null
          sold_location_id?: string | null
          status?: string
          to_send?: boolean
          updated_at?: string
          view_key?: string
        }
        Update: {
          amount?: number
          balance?: number
          buyer_email?: string | null
          buyer_name?: string
          buyer_phone?: string | null
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          payment_approved?: boolean
          payment_approved_at?: string | null
          payment_approved_by?: string | null
          payment_method?: string
          payment_reference?: string | null
          payment_status?: string
          personal_message?: string | null
          purchase_emailed_at?: string | null
          recipient_email?: string | null
          recipient_name?: string
          recipient_phone?: string | null
          refused_at?: string | null
          refused_by?: string | null
          refused_reason?: string | null
          reminded_at?: string | null
          sold_location_id?: string | null
          status?: string
          to_send?: boolean
          updated_at?: string
          view_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "gift_vouchers_sold_location_id_fkey"
            columns: ["sold_location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      google_drive_connection: {
        Row: {
          account_email: string | null
          connected_at: string
          connected_by: string | null
          id: boolean
          refresh_token: string
        }
        ComputedFields: never
        Insert: {
          account_email?: string | null
          connected_at?: string
          connected_by?: string | null
          id?: boolean
          refresh_token: string
        }
        Update: {
          account_email?: string | null
          connected_at?: string
          connected_by?: string | null
          id?: boolean
          refresh_token?: string
        }
        Relationships: []
      }
      invoice_audit_log: {
        Row: {
          changed_by: string | null
          created_at: string
          field_name: string
          id: string
          invoice_id: string
          new_value: string | null
          old_value: string | null
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          field_name: string
          id?: string
          invoice_id: string
          new_value?: string | null
          old_value?: string | null
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          field_name?: string
          id?: string
          invoice_id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_audit_log_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_items: {
        Row: {
          created_at: string
          description: string
          id: string
          invoice_id: string
          product_id: string | null
          quantity: number
          tax: number
          total: number
          unit_price: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id?: string
          invoice_id: string
          product_id?: string | null
          quantity?: number
          tax?: number
          total?: number
          unit_price?: number
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          invoice_id?: string
          product_id?: string | null
          quantity?: number
          tax?: number
          total?: number
          unit_price?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          invoice_id: string
          location_id: string | null
          payment_method: string
          received_by: string | null
          reference: string | null
          remove_reason: string | null
          removed_at: string | null
          removed_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id: string
          invoice_id: string
          location_id?: string | null
          payment_method: string
          received_by?: string | null
          reference?: string | null
          remove_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          invoice_id?: string
          location_id?: string | null
          payment_method?: string
          received_by?: string | null
          reference?: string | null
          remove_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_payments_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          cancellation_email_sent_at: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          client_address: string | null
          client_email: string | null
          client_name: string | null
          client_phone: string | null
          client_tin: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          delivery_fee: number
          deposit: number
          discount: number
          document_date: string
          document_number: string
          document_type: Database["public"]["Enums"]["document_type"]
          due_date: string | null
          ebm_number: string | null
          id: string
          location_id: string | null
          notes: string | null
          order_id: string | null
          paid_at: string | null
          private_note: string | null
          status: Database["public"]["Enums"]["document_status"]
          subtotal: number
          tax_amount: number
          tax_rate: number
          total: number
          updated_at: string
          vat_mode: string
        }
        ComputedFields: never
        Insert: {
          cancellation_email_sent_at?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          client_address?: string | null
          client_email?: string | null
          client_name?: string | null
          client_phone?: string | null
          client_tin?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          delivery_fee?: number
          deposit?: number
          discount?: number
          document_date?: string
          document_number: string
          document_type?: Database["public"]["Enums"]["document_type"]
          due_date?: string | null
          ebm_number?: string | null
          id?: string
          location_id?: string | null
          notes?: string | null
          order_id?: string | null
          paid_at?: string | null
          private_note?: string | null
          status?: Database["public"]["Enums"]["document_status"]
          subtotal?: number
          tax_amount?: number
          tax_rate?: number
          total?: number
          updated_at?: string
          vat_mode?: string
        }
        Update: {
          cancellation_email_sent_at?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          client_address?: string | null
          client_email?: string | null
          client_name?: string | null
          client_phone?: string | null
          client_tin?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          delivery_fee?: number
          deposit?: number
          discount?: number
          document_date?: string
          document_number?: string
          document_type?: Database["public"]["Enums"]["document_type"]
          due_date?: string | null
          ebm_number?: string | null
          id?: string
          location_id?: string | null
          notes?: string | null
          order_id?: string | null
          paid_at?: string | null
          private_note?: string | null
          status?: Database["public"]["Enums"]["document_status"]
          subtotal?: number
          tax_amount?: number
          tax_rate?: number
          total?: number
          updated_at?: string
          vat_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_points_log: {
        Row: {
          created_at: string
          customer_id: string
          description: string | null
          id: string
          order_id: string | null
          points: number
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          description?: string | null
          id?: string
          order_id?: string | null
          points: number
          type?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          description?: string | null
          id?: string
          order_id?: string | null
          points?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_points_log_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_subscribers: {
        Row: {
          created_at: string
          email: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
        }
        Relationships: []
      }
      notification_reads: {
        Row: {
          id: string
          notification_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          notification_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          id?: string
          notification_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          audience: string
          body: string | null
          created_at: string
          id: string
          link: string | null
          metadata: NonNullable<Json>
          title: string
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          metadata?: NonNullable<Json>
          title: string
          type?: string
          user_id?: string | null
        }
        Update: {
          audience?: string
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          metadata?: NonNullable<Json>
          title?: string
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      order_emails: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          order_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          order_id: string
          status?: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          order_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_emails_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_events: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string | null
          order_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string | null
          order_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string | null
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_item_costs: {
        Row: {
          created_at: string
          order_item_id: string
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          order_item_id: string
          unit_cost: number
        }
        Update: {
          created_at?: string
          order_item_id?: string
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_item_costs_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: true
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          created_at: string
          discount: number
          id: string
          order_id: string
          product_id: string | null
          quantity: number
          to_give: number
          total: number
          unit_price: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discount?: number
          id?: string
          order_id: string
          product_id?: string | null
          quantity?: number
          to_give?: number
          total?: number
          unit_price?: number
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          discount?: number
          id?: string
          order_id?: string
          product_id?: string | null
          quantity?: number
          to_give?: number
          total?: number
          unit_price?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      order_return_items: {
        Row: {
          damaged: boolean
          id: string
          name: string
          product_id: string | null
          quantity: number
          return_id: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          damaged?: boolean
          id?: string
          name: string
          product_id?: string | null
          quantity: number
          return_id: string
          variant_id?: string | null
        }
        Update: {
          damaged?: boolean
          id?: string
          name?: string
          product_id?: string | null
          quantity?: number
          return_id?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_return_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_return_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_return_items_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "order_returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_return_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      order_returns: {
        Row: {
          amount: number
          card: number
          created_at: string
          created_by: string | null
          debt: number
          id: string
          location_id: string | null
          method: string | null
          money: number
          order_id: string
          reason: string
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          card: number
          created_at?: string
          created_by?: string | null
          debt: number
          id: string
          location_id?: string | null
          method?: string | null
          money: number
          order_id: string
          reason: string
          reference?: string | null
        }
        Update: {
          amount?: number
          card?: number
          created_at?: string
          created_by?: string | null
          debt?: number
          id?: string
          location_id?: string | null
          method?: string | null
          money?: number
          order_id?: string
          reason?: string
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_returns_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_returns_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          cancellation_email_sent_at: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          channel: Database["public"]["Enums"]["sale_channel"]
          created_at: string
          credit_due: string | null
          customer_id: string | null
          delivery_by: string | null
          delivery_expected: string | null
          delivery_fee: number
          delivery_method: Database["public"]["Enums"]["delivery_method"]
          discount_amount: number
          guest_email: string | null
          guest_name: string | null
          guest_phone: string | null
          id: string
          location_id: string | null
          marketing_opt_in: boolean
          notes: string | null
          order_number: number
          order_source: string | null
          payment_approved: boolean
          payment_approved_at: string | null
          payment_approved_by: string | null
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          payment_status: Database["public"]["Enums"]["payment_status"]
          referral_points_awarded: number
          referrer_id: string | null
          save_info: boolean
          served_by: string | null
          shipping_address: string | null
          shipping_city: string | null
          status: Database["public"]["Enums"]["order_status"]
          stock_restored_at: string | null
          stock_reverted: boolean
          subtotal: number
          tax_amount: number
          total: number
          updated_at: string
          credit_due_on: string | null
          credit_sale_calendar: undefined | null
          is_open_credit: boolean | null
          vat_on_top: boolean | null
        }
        ComputedFields:
          | "credit_due_on"
          | "credit_sale_calendar"
          | "is_open_credit"
          | "vat_on_top"
        Insert: {
          cancellation_email_sent_at?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          channel?: Database["public"]["Enums"]["sale_channel"]
          created_at?: string
          credit_due?: string | null
          customer_id?: string | null
          delivery_by?: string | null
          delivery_expected?: string | null
          delivery_fee?: number
          delivery_method?: Database["public"]["Enums"]["delivery_method"]
          discount_amount?: number
          guest_email?: string | null
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          location_id?: string | null
          marketing_opt_in?: boolean
          notes?: string | null
          order_number?: number
          order_source?: string | null
          payment_approved?: boolean
          payment_approved_at?: string | null
          payment_approved_by?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          referral_points_awarded?: number
          referrer_id?: string | null
          save_info?: boolean
          served_by?: string | null
          shipping_address?: string | null
          shipping_city?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          stock_restored_at?: string | null
          stock_reverted?: boolean
          subtotal?: number
          tax_amount?: number
          total?: number
          updated_at?: string
        }
        Update: {
          cancellation_email_sent_at?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          channel?: Database["public"]["Enums"]["sale_channel"]
          created_at?: string
          credit_due?: string | null
          customer_id?: string | null
          delivery_by?: string | null
          delivery_expected?: string | null
          delivery_fee?: number
          delivery_method?: Database["public"]["Enums"]["delivery_method"]
          discount_amount?: number
          guest_email?: string | null
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          location_id?: string | null
          marketing_opt_in?: boolean
          notes?: string | null
          order_number?: number
          order_source?: string | null
          payment_approved?: boolean
          payment_approved_at?: string | null
          payment_approved_by?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          referral_points_awarded?: number
          referrer_id?: string | null
          save_info?: boolean
          served_by?: string | null
          shipping_address?: string | null
          shipping_city?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          stock_restored_at?: string | null
          stock_reverted?: boolean
          subtotal?: number
          tax_amount?: number
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      password_history: {
        Row: {
          created_at: string
          id: string
          password_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          password_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          password_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      pending_products: {
        Row: {
          created_at: string
          created_by: string | null
          live_at: string | null
          product_id: string
          shipment_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          live_at?: string | null
          product_id: string
          shipment_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          live_at?: string | null
          product_id?: string
          shipment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pending_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pending_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pending_products_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_credit_requests: {
        Row: {
          amount: number
          created_at: string
          customer_key: string
          customer_name: string
          days_late: number
          decided_at: string | null
          decided_by: string | null
          decided_name: string | null
          due: string
          id: string
          location_id: string
          max_owed: number | null
          order_id: string | null
          owed_before: number
          reason: string | null
          requested_by: string
          requested_name: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_key: string
          customer_name: string
          days_late: number
          decided_at?: string | null
          decided_by?: string | null
          decided_name?: string | null
          due: string
          id?: string
          location_id: string
          max_owed?: number | null
          order_id?: string | null
          owed_before: number
          reason?: string | null
          requested_by: string
          requested_name: string
          status?: string
        }
        Update: {
          amount?: number
          created_at?: string
          customer_key?: string
          customer_name?: string
          days_late?: number
          decided_at?: string | null
          decided_by?: string | null
          decided_name?: string | null
          due?: string
          id?: string
          location_id?: string
          max_owed?: number | null
          order_id?: string | null
          owed_before?: number
          reason?: string | null
          requested_by?: string
          requested_name?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pos_credit_requests_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_credit_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_day_closings: {
        Row: {
          cash_left: number
          cash_out: number
          closed_at: string
          closed_by: string
          counted_cash: number
          difference: number
          expected_cash: number
          id: string
          location_id: string
          note: string | null
          opening_cash: number
          period_start: string
          summary: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          cash_left: number
          cash_out: number
          closed_at: string
          closed_by: string
          counted_cash: number
          difference: number
          expected_cash: number
          id?: string
          location_id: string
          note?: string | null
          opening_cash: number
          period_start: string
          summary: NonNullable<Json>
        }
        Update: {
          cash_left?: number
          cash_out?: number
          closed_at?: string
          closed_by?: string
          counted_cash?: number
          difference?: number
          expected_cash?: number
          id?: string
          location_id?: string
          note?: string | null
          opening_cash?: number
          period_start?: string
          summary?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "pos_day_closings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_discount_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decided_name: string | null
          id: string
          items: NonNullable<Json>
          location_id: string
          net_total: number
          normal_total: number
          order_id: string | null
          reason: string | null
          requested_by: string
          requested_name: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_name?: string | null
          id?: string
          items: NonNullable<Json>
          location_id: string
          net_total: number
          normal_total: number
          order_id?: string | null
          reason?: string | null
          requested_by: string
          requested_name: string
          status?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_name?: string | null
          id?: string
          items?: NonNullable<Json>
          location_id?: string
          net_total?: number
          normal_total?: number
          order_id?: string | null
          reason?: string | null
          requested_by?: string
          requested_name?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pos_discount_requests_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_discount_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_held_sales: {
        Row: {
          created_at: string
          draft: NonNullable<Json>
          held_by: string
          id: string
          item_count: number
          label: string
          location_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          draft: NonNullable<Json>
          held_by?: string
          id?: string
          item_count: number
          label: string
          location_id: string
          total: number
        }
        Update: {
          created_at?: string
          draft?: NonNullable<Json>
          held_by?: string
          id?: string
          item_count?: number
          label?: string
          location_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "pos_held_sales_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_sale_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          location_id: string | null
          order_id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          received_by: string | null
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          location_id?: string | null
          order_id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          received_by?: string | null
          reference?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          location_id?: string | null
          order_id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          received_by?: string | null
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pos_sale_payments_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_sale_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      product_audit_log: {
        Row: {
          action: string
          changes: NonNullable<Json>
          created_at: string
          id: string
          performed_by: string | null
          product_id: string
          product_name: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          changes?: NonNullable<Json>
          created_at?: string
          id?: string
          performed_by?: string | null
          product_id: string
          product_name?: string | null
        }
        Update: {
          action?: string
          changes?: NonNullable<Json>
          created_at?: string
          id?: string
          performed_by?: string | null
          product_id?: string
          product_name?: string | null
        }
        Relationships: []
      }
      product_stock: {
        Row: {
          created_at: string
          id: string
          location_id: string
          product_id: string
          quantity: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          location_id: string
          product_id: string
          quantity?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          location_id?: string
          product_id?: string
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          attributes: Json | null
          barcode: string | null
          compare_at_price: number | null
          cost_price: number | null
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean
          price_override: number | null
          product_id: string
          sku: string | null
          stock_quantity: number
          updated_at: string
          variant_name: string
        }
        ComputedFields: never
        Insert: {
          attributes?: Json | null
          barcode?: string | null
          compare_at_price?: number | null
          cost_price?: number | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          price_override?: number | null
          product_id: string
          sku?: string | null
          stock_quantity?: number
          updated_at?: string
          variant_name: string
        }
        Update: {
          attributes?: Json | null
          barcode?: string | null
          compare_at_price?: number | null
          cost_price?: number | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          price_override?: number | null
          product_id?: string
          sku?: string | null
          stock_quantity?: number
          updated_at?: string
          variant_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          ai_attributes: NonNullable<Json>
          category_id: string | null
          compare_at_price: number | null
          cost_price: number
          country_of_origin: string | null
          created_at: string
          description: string | null
          description_fr: string | null
          description_rw: string | null
          featured: boolean
          hidden_images: string[]
          id: string
          images: string[] | null
          is_active: boolean
          is_online: boolean
          key_features: string[]
          low_stock_threshold: number
          name: string
          price: number
          sku: string | null
          slug: string
          stock_quantity: number
          supplier_id: string | null
          supplier_invoice: string | null
          tax_enabled: boolean
          updated_at: string
          variant_attributes: NonNullable<Json>
          whats_included: string[]
        }
        ComputedFields: never
        Insert: {
          ai_attributes?: NonNullable<Json>
          category_id?: string | null
          compare_at_price?: number | null
          cost_price?: number
          country_of_origin?: string | null
          created_at?: string
          description?: string | null
          description_fr?: string | null
          description_rw?: string | null
          featured?: boolean
          hidden_images?: string[]
          id?: string
          images?: string[] | null
          is_active?: boolean
          is_online?: boolean
          key_features?: string[]
          low_stock_threshold?: number
          name: string
          price?: number
          sku?: string | null
          slug: string
          stock_quantity?: number
          supplier_id?: string | null
          supplier_invoice?: string | null
          tax_enabled?: boolean
          updated_at?: string
          variant_attributes?: NonNullable<Json>
          whats_included?: string[]
        }
        Update: {
          ai_attributes?: NonNullable<Json>
          category_id?: string | null
          compare_at_price?: number | null
          cost_price?: number
          country_of_origin?: string | null
          created_at?: string
          description?: string | null
          description_fr?: string | null
          description_rw?: string | null
          featured?: boolean
          hidden_images?: string[]
          id?: string
          images?: string[] | null
          is_active?: boolean
          is_online?: boolean
          key_features?: string[]
          low_stock_threshold?: number
          name?: string
          price?: number
          sku?: string | null
          slug?: string
          stock_quantity?: number
          supplier_id?: string | null
          supplier_invoice?: string | null
          tax_enabled?: boolean
          updated_at?: string
          variant_attributes?: NonNullable<Json>
          whats_included?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          assigned_location_id: string | null
          backup_codes_hash: string[] | null
          city: string | null
          created_at: string
          failed_login_attempts: number
          full_name: string | null
          id: string
          last_activity_at: string | null
          last_password_change: string | null
          locked_until: string | null
          loyalty_points: number
          mfa_enrolled: boolean
          phone: string | null
          shipping_address: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_location_id?: string | null
          backup_codes_hash?: string[] | null
          city?: string | null
          created_at?: string
          failed_login_attempts?: number
          full_name?: string | null
          id?: string
          last_activity_at?: string | null
          last_password_change?: string | null
          locked_until?: string | null
          loyalty_points?: number
          mfa_enrolled?: boolean
          phone?: string | null
          shipping_address?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          assigned_location_id?: string | null
          backup_codes_hash?: string[] | null
          city?: string | null
          created_at?: string
          failed_login_attempts?: number
          full_name?: string | null
          id?: string
          last_activity_at?: string | null
          last_password_change?: string | null
          locked_until?: string | null
          loyalty_points?: number
          mfa_enrolled?: boolean
          phone?: string | null
          shipping_address?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_assigned_location_id_fkey"
            columns: ["assigned_location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_items: {
        Row: {
          created_at: string
          id: string
          product_id: string | null
          purchase_order_id: string
          quantity: number
          received_quantity: number
          supplier_name: string | null
          total: number
          unit_cost: number
          unit_price: number | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_id?: string | null
          purchase_order_id: string
          quantity?: number
          received_quantity?: number
          supplier_name?: string | null
          total?: number
          unit_cost?: number
          unit_price?: number | null
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string | null
          purchase_order_id?: string
          quantity?: number
          received_quantity?: number
          supplier_name?: string | null
          total?: number
          unit_cost?: number
          unit_price?: number | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          created_at: string
          created_by: string | null
          currency: string
          exchange_rate: number | null
          expected_delivery: string | null
          id: string
          notes: string | null
          po_number: string
          shipment_id: string | null
          status: Database["public"]["Enums"]["po_status"]
          subtotal: number
          supplier_id: string | null
          tax: number
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          currency?: string
          exchange_rate?: number | null
          expected_delivery?: string | null
          id?: string
          notes?: string | null
          po_number: string
          shipment_id?: string | null
          status?: Database["public"]["Enums"]["po_status"]
          subtotal?: number
          supplier_id?: string | null
          tax?: number
          total?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency?: string
          exchange_rate?: number | null
          expected_delivery?: string | null
          id?: string
          notes?: string | null
          po_number?: string
          shipment_id?: string | null
          status?: Database["public"]["Enums"]["po_status"]
          subtotal?: number
          supplier_id?: string | null
          tax?: number
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          device_label: string | null
          endpoint: string
          id: string
          last_used_at: string | null
          p256dh: string
          platform: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          device_label?: string | null
          endpoint: string
          id?: string
          last_used_at?: string | null
          p256dh: string
          platform?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          device_label?: string | null
          endpoint?: string
          id?: string
          last_used_at?: string | null
          p256dh?: string
          platform?: string | null
          user_id?: string
        }
        Relationships: []
      }
      reviews: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          is_approved: boolean
          product_id: string
          rating: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          is_approved?: boolean
          product_id: string
          rating?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          is_approved?: boolean
          product_id?: string
          rating?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_goals: {
        Row: {
          amount: number
          month: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          month: string
          updated_at?: string
        }
        Update: {
          amount?: number
          month?: string
          updated_at?: string
        }
        Relationships: []
      }
      settings_history: {
        Row: {
          area: string
          changed_at: string
          changed_by: string | null
          changed_by_name: string | null
          field: string
          id: string
          new_value: string | null
          old_value: string | null
        }
        ComputedFields: never
        Insert: {
          area: string
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string | null
          field: string
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Update: {
          area?: string
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string | null
          field?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Relationships: []
      }
      shipment_costing: {
        Row: {
          settings: NonNullable<Json>
          shipment_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          settings: NonNullable<Json>
          shipment_id: string
          updated_at?: string
        }
        Update: {
          settings?: NonNullable<Json>
          shipment_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipment_costing_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: true
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      shipment_costs: {
        Row: {
          approved_at: string
          approved_by: string | null
          duty: number
          fees: number
          goods: number
          item_id: string
          landed_cost: number
          new_cost: number
          new_price: number
          old_cost: number
          old_pieces: number
          old_price: number
          product_id: string | null
          quantity: number
          shipment_id: string
          variant_id: string | null
          vat: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          approved_by?: string | null
          duty: number
          fees: number
          goods: number
          item_id: string
          landed_cost: number
          new_cost: number
          new_price: number
          old_cost: number
          old_pieces: number
          old_price: number
          product_id?: string | null
          quantity: number
          shipment_id: string
          variant_id?: string | null
          vat: number
        }
        Update: {
          approved_at?: string
          approved_by?: string | null
          duty?: number
          fees?: number
          goods?: number
          item_id?: string
          landed_cost?: number
          new_cost?: number
          new_price?: number
          old_cost?: number
          old_pieces?: number
          old_price?: number
          product_id?: string | null
          quantity?: number
          shipment_id?: string
          variant_id?: string | null
          vat?: number
        }
        Relationships: [
          {
            foreignKeyName: "shipment_costs_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipment_costs_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipment_costs_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipment_costs_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      shipment_files: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          mime: string | null
          name: string
          path: string
          shipment_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          mime?: string | null
          name: string
          path: string
          shipment_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          mime?: string | null
          name?: string
          path?: string
          shipment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipment_files_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      shipment_steps: {
        Row: {
          created_at: string
          created_by: string | null
          happened_on: string
          id: string
          shipment_id: string
          step: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          happened_on: string
          id?: string
          shipment_id: string
          step: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          happened_on?: string
          id?: string
          shipment_id?: string
          step?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipment_steps_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      shipments: {
        Row: {
          cargo_company: string | null
          cbm: number | null
          cny_rate: number | null
          created_at: string
          created_by: string | null
          expected_arrival: string | null
          id: string
          notes: string | null
          shipment_number: string
          tracking_number: string | null
          updated_at: string
          usd_rate: number | null
        }
        ComputedFields: never
        Insert: {
          cargo_company?: string | null
          cbm?: number | null
          cny_rate?: number | null
          created_at?: string
          created_by?: string | null
          expected_arrival?: string | null
          id?: string
          notes?: string | null
          shipment_number?: string
          tracking_number?: string | null
          updated_at?: string
          usd_rate?: number | null
        }
        Update: {
          cargo_company?: string | null
          cbm?: number | null
          cny_rate?: number | null
          created_at?: string
          created_by?: string | null
          expected_arrival?: string | null
          id?: string
          notes?: string | null
          shipment_number?: string
          tracking_number?: string | null
          updated_at?: string
          usd_rate?: number | null
        }
        Relationships: []
      }
      staff_access_log: {
        Row: {
          action: string
          changed_by: string | null
          created_at: string
          detail: string | null
          id: string
          person: string
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_by?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          person: string
        }
        Update: {
          action?: string
          changed_by?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          person?: string
        }
        Relationships: []
      }
      staff_days_off: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          end_date: string
          id: string
          note: string | null
          person: string
          start_date: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          end_date: string
          id?: string
          note?: string | null
          person: string
          start_date: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          end_date?: string
          id?: string
          note?: string | null
          person?: string
          start_date?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      staff_discount_limits: {
        Row: {
          email: string
          max_percent: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          email: string
          max_percent: number
          user_id?: string | null
        }
        Update: {
          email?: string
          max_percent?: number
          user_id?: string | null
        }
        Relationships: []
      }
      staff_invites: {
        Row: {
          created_at: string
          email: string
          invited_by: string | null
          location_id: string | null
          roles: Database["public"]["Enums"]["app_role"][]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          invited_by?: string | null
          location_id?: string | null
          roles: Database["public"]["Enums"]["app_role"][]
        }
        Update: {
          created_at?: string
          email?: string
          invited_by?: string | null
          location_id?: string | null
          roles?: Database["public"]["Enums"]["app_role"][]
        }
        Relationships: [
          {
            foreignKeyName: "staff_invites_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_paused: {
        Row: {
          paused_at: string
          paused_by: string | null
          roles: Database["public"]["Enums"]["app_role"][]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          paused_at?: string
          paused_by?: string | null
          roles: Database["public"]["Enums"]["app_role"][]
          user_id: string
        }
        Update: {
          paused_at?: string
          paused_by?: string | null
          roles?: Database["public"]["Enums"]["app_role"][]
          user_id?: string
        }
        Relationships: []
      }
      stock_count_lines: {
        Row: {
          count_id: string
          counted: number
          counted_at: string
          counted_by: string | null
          id: string
          product_id: string
          system_quantity: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          count_id: string
          counted: number
          counted_at?: string
          counted_by?: string | null
          id?: string
          product_id: string
          system_quantity: number
          variant_id?: string | null
        }
        Update: {
          count_id?: string
          counted?: number
          counted_at?: string
          counted_by?: string | null
          id?: string
          product_id?: string
          system_quantity?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_lines_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_counts: {
        Row: {
          category_id: string | null
          finished_at: string | null
          finished_by: string | null
          id: string
          location_id: string
          started_at: string
          started_by: string | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          finished_at?: string | null
          finished_by?: string | null
          id?: string
          location_id: string
          started_at?: string
          started_by?: string | null
          status?: string
          title: string
        }
        Update: {
          category_id?: string | null
          finished_at?: string | null
          finished_by?: string | null
          id?: string
          location_id?: string
          started_at?: string
          started_by?: string | null
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_counts_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_locations: {
        Row: {
          address: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      stock_movements: {
        Row: {
          cause: string | null
          created_at: string
          id: string
          location_id: string | null
          movement_type: Database["public"]["Enums"]["stock_movement_type"]
          new_stock: number
          performed_by: string | null
          previous_stock: number
          product_id: string | null
          quantity: number
          reason: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          cause?: string | null
          created_at?: string
          id?: string
          location_id?: string | null
          movement_type: Database["public"]["Enums"]["stock_movement_type"]
          new_stock?: number
          performed_by?: string | null
          previous_stock?: number
          product_id?: string | null
          quantity: number
          reason?: string | null
          variant_id?: string | null
        }
        Update: {
          cause?: string | null
          created_at?: string
          id?: string
          location_id?: string | null
          movement_type?: Database["public"]["Enums"]["stock_movement_type"]
          new_stock?: number
          performed_by?: string | null
          previous_stock?: number
          product_id?: string | null
          quantity?: number
          reason?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_transfer_lines: {
        Row: {
          arrived_quantity: number | null
          id: string
          product_id: string
          quantity: number
          transfer_id: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          arrived_quantity?: number | null
          id?: string
          product_id: string
          quantity: number
          transfer_id: string
          variant_id?: string | null
        }
        Update: {
          arrived_quantity?: number | null
          id?: string
          product_id?: string
          quantity?: number
          transfer_id?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfer_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_lines_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "stock_transfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_transfers: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          from_location_id: string
          id: string
          sent_at: string
          sent_by: string | null
          status: string
          to_location_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          from_location_id: string
          id?: string
          sent_at?: string
          sent_by?: string | null
          status?: string
          to_location_id: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          from_location_id?: string
          id?: string
          sent_at?: string
          sent_by?: string | null
          status?: string
          to_location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfers_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          contact_person: string | null
          created_at: string
          email: string | null
          id: string
          name: string
          notes: string | null
          payment_terms: string | null
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          contact_person?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          payment_terms?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          contact_person?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          payment_terms?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      variant_stock: {
        Row: {
          id: string
          location_id: string
          quantity: number
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          location_id: string
          quantity?: number
          updated_at?: string
          variant_id: string
        }
        Update: {
          id?: string
          location_id?: string
          quantity?: number
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "variant_stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "stock_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variant_stock_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      voucher_redemptions: {
        Row: {
          amount_used: number
          created_at: string
          id: string
          order_id: string
          returned_at: string | null
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          amount_used: number
          created_at?: string
          id?: string
          order_id: string
          returned_at?: string | null
          voucher_id: string
        }
        Update: {
          amount_used?: number
          created_at?: string
          id?: string
          order_id?: string
          returned_at?: string | null
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "voucher_redemptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voucher_redemptions_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "gift_vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      website_content: {
        Row: {
          content_key: string
          content_value: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content_key: string
          content_value?: string
          id?: string
          updated_at?: string
        }
        Update: {
          content_key?: string
          content_value?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      whatsapp_order_requests: {
        Row: {
          created_at: string
          id: string
          items: NonNullable<Json>
          kind: string
          order_id: string | null
          ref: string
          status: string
          subtotal: number
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          items: NonNullable<Json>
          kind: string
          order_id?: string | null
          ref: string
          status?: string
          subtotal?: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          items?: NonNullable<Json>
          kind?: string
          order_id?: string | null
          ref?: string
          status?: string
          subtotal?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_order_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      wishlist_items: {
        Row: {
          created_at: string
          id: string
          product_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wishlist_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wishlist_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      products_public: {
        Row: {
          category_id: string | null
          created_at: string | null
          description: string | null
          featured: boolean | null
          id: string | null
          images: string[] | null
          is_active: boolean | null
          low_stock_threshold: number | null
          name: string | null
          price: number | null
          sku: string | null
          slug: string | null
          stock_quantity: number | null
          tax_enabled: boolean | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string | null
          description?: string | null
          featured?: boolean | null
          id?: string | null
          images?: string[] | null
          is_active?: boolean | null
          low_stock_threshold?: number | null
          name?: string | null
          price?: number | null
          sku?: string | null
          slug?: string | null
          stock_quantity?: number | null
          tax_enabled?: boolean | null
          updated_at?: string | null
        }
        Update: {
          category_id?: string | null
          created_at?: string | null
          description?: string | null
          featured?: boolean | null
          id?: string | null
          images?: string[] | null
          is_active?: boolean | null
          low_stock_threshold?: number | null
          name?: string | null
          price?: number | null
          sku?: string | null
          slug?: string | null
          stock_quantity?: number | null
          tax_enabled?: boolean | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_shared_document: {
        Args: { p_seen: string; p_token: string }
        Returns: undefined
      }
      add_shipment_list: {
        Args: {
          p_currency?: string
          p_lines: Json
          p_rate?: number
          p_shipment: string
          p_supplier: string
        }
        Returns: string
      }
      adjust_variant_stock: {
        Args: {
          p_location_id: string
          p_movement_type?: Database["public"]["Enums"]["stock_movement_type"]
          p_new_quantity: number
          p_reason?: string
          p_variant_id: string
        }
        Returns: undefined
      }
      approve_order_payment: { Args: { order_id: string }; Returns: undefined }
      approve_shipment_costs: {
        Args: { p_lines: Json; p_shipment: string }
        Returns: number
      }
      ask_days_off: {
        Args: { p_from: string; p_note?: string; p_to: string; p_user?: string }
        Returns: string
      }
      buy_egift_card: { Args: { p_card: Json; p_id: string }; Returns: string }
      calendar_occurrences: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["calendar_events"]["Row"],
            Database["public"]["Tables"]["calendar_events"]["ComputedFields"]
          >
          p_from: string
          p_to: string
        }
        Returns: string[]
      }
      calendar_set_done: {
        Args: { p_date: string; p_done: boolean; p_event_id: string }
        Returns: undefined
      }
      campaign_price: {
        Args: { p_discount: number; p_mode: string; p_price: number }
        Returns: number
      }
      can_access_location: { Args: { _loc: string }; Returns: boolean }
      cancel_days_off: { Args: { p_id: string }; Returns: undefined }
      cancel_invoice: {
        Args: {
          p_invoice_id: string
          p_reason: string
          p_restore_stock?: boolean
        }
        Returns: Json
      }
      cancel_order: {
        Args: {
          p_order_id: string
          p_reason: string
          p_restore_stock?: boolean
        }
        Returns: Json
      }
      cancel_pos_credit: { Args: { p_id: string }; Returns: undefined }
      cancel_pos_discount: { Args: { p_id: string }; Returns: undefined }
      cancel_sold_egift_card: {
        Args: { p_id: string; p_reason: string }
        Returns: undefined
      }
      cancel_stock_count: { Args: { p_count_id: string }; Returns: undefined }
      cancel_stock_move: { Args: { p_transfer_id: string }; Returns: undefined }
      change_stock: {
        Args: {
          p_cause: string
          p_change?: number
          p_counted?: number
          p_location_id: string
          p_note?: string
          p_product_id: string
          p_variant_id?: string
        }
        Returns: number
      }
      check_credit_due: { Args: { p_due: string }; Returns: undefined }
      check_customer_credit: {
        Args: { p_customer: string; p_location: string; p_phone: string }
        Returns: Json
      }
      check_egift_code: {
        Args: { p_code: string }
        Returns: {
          amount: number
          balance: number
          buyer_email: string | null
          buyer_name: string
          buyer_phone: string | null
          code: string
          created_at: string
          expires_at: string
          id: string
          payment_approved: boolean
          payment_approved_at: string | null
          payment_approved_by: string | null
          payment_method: string
          payment_reference: string | null
          payment_status: string
          personal_message: string | null
          purchase_emailed_at: string | null
          recipient_email: string | null
          recipient_name: string
          recipient_phone: string | null
          refused_at: string | null
          refused_by: string | null
          refused_reason: string | null
          reminded_at: string | null
          sold_location_id: string | null
          status: string
          to_send: boolean
          updated_at: string
          view_key: string
        }[]
        SetofOptions: {
          from: "*"
          to: "gift_vouchers"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      check_stock_team: { Args: { p_location_id: string }; Returns: undefined }
      check_supabase_usage: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      claim_campaign_recipients: {
        Args: { p_campaign_id: string; p_limit: number }
        Returns: {
          business_contact_id: string | null
          campaign_id: string
          claimed_at: string | null
          company_name: string | null
          created_at: string
          email: string
          error: string | null
          first_opened_at: string | null
          greeting_name: string | null
          id: string
          last_opened_at: string | null
          open_count: number
          quote_invoice_id: string | null
          quote_requested_at: string | null
          sent_at: string | null
          status: string
          token: string
        }[]
        SetofOptions: {
          from: "*"
          to: "campaign_recipients"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      close_pos_day: {
        Args: {
          p_cash_left?: number
          p_cash_out: number
          p_counted_cash: number
          p_location: string
          p_note?: string
          p_opening_cash: number
        }
        Returns: {
          cash_left: number
          cash_out: number
          closed_at: string
          closed_by: string
          counted_cash: number
          difference: number
          expected_cash: number
          id: string
          location_id: string
          note: string | null
          opening_cash: number
          period_start: string
          summary: NonNullable<Json>
        }
        SetofOptions: {
          from: "*"
          to: "pos_day_closings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      close_silent_drive_runs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      complete_pos_sale: {
        Args: {
          p_initial_payment?: number
          p_items: Json
          p_order: Json
          p_tax_rate: number
          p_voucher_amount?: number
          p_voucher_code?: string
        }
        Returns: {
          id: string
          order_number: number
          receipt_id: string
        }[]
      }
      count_stock_line: {
        Args: {
          p_count_id: string
          p_counted?: number
          p_product_id: string
          p_variant_id?: string
        }
        Returns: undefined
      }
      create_guest_order: {
        Args: { p_items: Json; p_order: Json }
        Returns: {
          id: string
          order_number: number
        }[]
      }
      credit_customer_key: {
        Args: { p_customer: string; p_phone: string }
        Returns: string
      }
      credit_due_on: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: string
      }
      credit_sale_calendar: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      credit_standing: {
        Args: { p_key: string; p_location?: string; p_skip?: string }
        Returns: {
          days_late: number
          max_owed: number
          owed: number
          owed_here: number
        }[]
      }
      days_off_text: { Args: { p_from: string; p_to: string }; Returns: string }
      decide_days_off: {
        Args: { p_approve: boolean; p_id: string }
        Returns: undefined
      }
      decide_egift_card: {
        Args: { p_approve: boolean; p_id: string; p_note?: string }
        Returns: string
      }
      decide_pos_credit: {
        Args: { p_approve: boolean; p_id: string }
        Returns: undefined
      }
      decide_pos_discount: {
        Args: { p_approve: boolean; p_id: string }
        Returns: undefined
      }
      default_location_id: { Args: Record<PropertyKey, never>; Returns: string }
      delete_drawer_expense: { Args: { p_id: string }; Returns: undefined }
      delete_my_account: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      delete_shipment: { Args: { p_id: string }; Returns: undefined }
      dispatch_calendar_reminders: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_plan_prompt: { Args: { _kind: string }; Returns: undefined }
      dispatch_zero_sales_check: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      document_for_change: {
        Args: { p_id: string }
        Returns: {
          cancellation_email_sent_at: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          client_address: string | null
          client_email: string | null
          client_name: string | null
          client_phone: string | null
          client_tin: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          delivery_fee: number
          deposit: number
          discount: number
          document_date: string
          document_number: string
          document_type: Database["public"]["Enums"]["document_type"]
          due_date: string | null
          ebm_number: string | null
          id: string
          location_id: string | null
          notes: string | null
          order_id: string | null
          paid_at: string | null
          private_note: string | null
          status: Database["public"]["Enums"]["document_status"]
          subtotal: number
          tax_amount: number
          tax_rate: number
          total: number
          updated_at: string
          vat_mode: string
        }
        SetofOptions: {
          from: "*"
          to: "invoices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      document_vat: {
        Args: { p_base: number; p_mode: string; p_rate: number }
        Returns: number
      }
      expense_bill_next: {
        Args: { p_after: string; p_first: string; p_repeats: string }
        Returns: string
      }
      extend_egift_card: {
        Args: { p_id: string; p_note?: string; p_until: string }
        Returns: string
      }
      finish_stock_count: { Args: { p_count_id: string }; Returns: number }
      follow_up_credit: {
        Args: { p_due?: string; p_kind: string; p_orders: string[] }
        Returns: number
      }
      generate_voucher_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_admin_products_with_costs: {
        Args: Record<PropertyKey, never>
        Returns: {
          ai_attributes: NonNullable<Json>
          category_id: string | null
          compare_at_price: number | null
          cost_price: number
          country_of_origin: string | null
          created_at: string
          description: string | null
          description_fr: string | null
          description_rw: string | null
          featured: boolean
          hidden_images: string[]
          id: string
          images: string[] | null
          is_active: boolean
          is_online: boolean
          key_features: string[]
          low_stock_threshold: number
          name: string
          price: number
          sku: string | null
          slug: string
          stock_quantity: number
          supplier_id: string | null
          supplier_invoice: string | null
          tax_enabled: boolean
          updated_at: string
          variant_attributes: NonNullable<Json>
          whats_included: string[]
        }[]
        SetofOptions: {
          from: "*"
          to: "products"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_admin_variants_with_costs: {
        Args: Record<PropertyKey, never>
        Returns: {
          attributes: Json | null
          barcode: string | null
          compare_at_price: number | null
          cost_price: number | null
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean
          price_override: number | null
          product_id: string
          sku: string | null
          stock_quantity: number
          updated_at: string
          variant_name: string
        }[]
        SetofOptions: {
          from: "*"
          to: "product_variants"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_bestseller_ids: {
        Args: { p_days?: number; p_limit?: number }
        Returns: {
          product_id: string
        }[]
      }
      get_campaign_catalogue: { Args: { p_token: string }; Returns: Json }
      get_product_variants: {
        Args: { p_product_id: string }
        Returns: {
          attributes: Json
          compare_at_price: number
          id: string
          image_url: string
          is_active: boolean
          price_override: number
          sku: string
          stock_quantity: number
          variant_name: string
        }[]
      }
      get_public_business_settings: {
        Args: Record<PropertyKey, never>
        Returns: {
          address: string
          business_name: string
          city: string
          country: string
          created_at: string
          currency: string
          delivery_fee: number
          email: string
          free_delivery_from: number
          id: string
          logo_url: string
          loyalty_points_rate: number
          loyalty_redemption_rate: number
          loyalty_tiers: Json
          opening_hours: Json
          pay_code: string
          pay_code_name: string
          phone: string
          receipt_footer: string
          receipt_header: string
          receipt_logo_url: string
          shop_enabled: boolean
          tagline: string
          tin: string
          updated_at: string
          vat_percentage: number
          vouchers_enabled: boolean
          whatsapp_number: string
        }[]
      }
      get_public_website_content: {
        Args: Record<PropertyKey, never>
        Returns: {
          content_key: string
          content_value: string
        }[]
      }
      get_shared_document: { Args: { p_token: string }; Returns: Json }
      get_user_id_by_email: { Args: { _email: string }; Returns: string }
      hand_over_goods: {
        Args: { p_arrived?: boolean; p_lines: Json; p_order: string }
        Returns: number
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_open_credit: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      log_document_message: {
        Args: { p_id: string; p_kind: string; p_reminder?: boolean }
        Returns: undefined
      }
      log_egift_message: {
        Args: { p_id: string; p_kind: string; p_to: string }
        Returns: undefined
      }
      log_order_message: {
        Args: { p_kind: string; p_note: string; p_order: string }
        Returns: undefined
      }
      log_whatsapp_order_request: {
        Args: { p_items: Json; p_kind: string; p_ref: string }
        Returns: undefined
      }
      make_document_sale: {
        Args: {
          p_due: string
          p_give: boolean
          p_id: string
          p_lines: Json
          p_location: string
          p_method: string
          p_reference: string
          p_seen: string
        }
        Returns: Json
      }
      make_drive_backup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      make_order_document: {
        Args: { p_order: string; p_type: string }
        Returns: string
      }
      my_devices: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          ip: string
          is_current: boolean
          last_used_at: string
          signed_in_at: string
          user_agent: string
        }[]
      }
      my_discount_limit: { Args: Record<PropertyKey, never>; Returns: number }
      my_egift_card: {
        Args: { p_ref: string }
        Returns: {
          amount: number
          balance: number
          buyer_name: string
          code: string
          expires_at: string
          personal_message: string
          recipient_name: string
          status: string
        }[]
      }
      my_newsletter_status: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      notify_staff: {
        Args: {
          _body: string
          _link: string
          _metadata?: Json
          _title: string
          _type: string
        }
        Returns: undefined
      }
      pay_expense_bill: {
        Args: { p_bill: string; p_due: string; p_expense: Json }
        Returns: string
      }
      place_online_order: {
        Args: { p_items: Json; p_order: Json; p_voucher_code?: string }
        Returns: {
          delivery_fee: number
          discount_amount: number
          id: string
          order_number: number
          payment_method: Database["public"]["Enums"]["payment_method"]
          subtotal: number
          total: number
        }[]
      }
      pos_day_summary: { Args: { p_location: string }; Returns: Json }
      pos_item_list: { Args: { p_items: Json }; Returns: Json }
      put_stock: {
        Args: {
          p_cause?: string
          p_change: number
          p_location_id: string
          p_product_id: string
          p_reason: string
          p_type: Database["public"]["Enums"]["stock_movement_type"]
          p_variant_id: string
        }
        Returns: undefined
      }
      recalculate_purchase_order: {
        Args: { p_order_id: string; p_rate: number }
        Returns: undefined
      }
      receive_delivery: {
        Args: {
          p_close?: boolean
          p_lines: Json
          p_location_id: string
          p_order_id: string
        }
        Returns: Database["public"]["Enums"]["po_status"]
      }
      receive_delivery_payment: {
        Args: {
          p_batch: string
          p_method: string
          p_order: string
          p_reference?: string
        }
        Returns: number
      }
      receive_stock_move: {
        Args: { p_lines?: Json; p_lost?: boolean; p_transfer_id: string }
        Returns: undefined
      }
      recount_stock: { Args: { p_product_id?: string }; Returns: undefined }
      redeem_voucher: {
        Args: { p_amount: number; p_order_id: string; p_voucher_code: string }
        Returns: string
      }
      reject_order_payment: {
        Args: { order_id: string; rejection_note?: string }
        Returns: undefined
      }
      remove_credit_payment: {
        Args: { p_payment: string; p_reason: string }
        Returns: number
      }
      remove_invoice_payment: {
        Args: { p_payment: string; p_reason: string }
        Returns: undefined
      }
      request_campaign_quote: {
        Args: {
          p_contact_name?: string
          p_items: Json
          p_message?: string
          p_phone?: string
          p_token: string
        }
        Returns: string
      }
      request_pos_credit: {
        Args: {
          p_amount: number
          p_customer: string
          p_due: string
          p_location: string
          p_name: string
          p_phone: string
          p_reason?: string
        }
        Returns: string
      }
      request_pos_discount: {
        Args: {
          p_items: Json
          p_location: string
          p_net: number
          p_reason?: string
        }
        Returns: string
      }
      restore_order_stock: {
        Args: { p_order_id: string; p_reason: string }
        Returns: number
      }
      return_egift_money: { Args: { p_order: string }; Returns: undefined }
      return_order_items: {
        Args: {
          p_amount: number
          p_id: string
          p_lines: Json
          p_method: string
          p_money: number
          p_order: string
          p_reason: string
          p_reference?: string
        }
        Returns: Json
      }
      save_document: {
        Args: { p_doc: Json; p_id: string; p_items: Json; p_seen?: string }
        Returns: string
      }
      save_drawer_expense: {
        Args: { p_expense: Json; p_id?: string }
        Returns: string
      }
      save_purchase_order: {
        Args: {
          p_currency?: string
          p_expected_delivery?: string
          p_items: Json
          p_notes?: string
          p_order_id?: string
          p_rate?: number
          p_supplier_id: string
          p_vat?: boolean
        }
        Returns: string
      }
      save_shipment: {
        Args: { p_id?: string; p_orders: string[]; p_shipment: Json }
        Returns: string
      }
      save_team_email: {
        Args: {
          p_id: string
          p_message: string
          p_people: Json
          p_subject: string
          p_updates: Json
        }
        Returns: string
      }
      sell_egift_card: {
        Args: { p_card: Json; p_id: string; p_location: string }
        Returns: Json
      }
      send_stock: {
        Args: {
          p_arrived?: boolean
          p_from: string
          p_items: Json
          p_to: string
        }
        Returns: string
      }
      set_credit_limit: {
        Args: { p_key: string; p_max: number; p_name: string }
        Returns: undefined
      }
      set_document_status: {
        Args: { p_id: string; p_status: string }
        Returns: undefined
      }
      set_first_credit_due: {
        Args: { p_due: string; p_order: string }
        Returns: undefined
      }
      set_order_source: {
        Args: { p_order_id: string; p_referrer?: string; p_source: string }
        Returns: number
      }
      set_shipment_step: {
        Args: { p_day: string; p_shipment: string; p_step: string }
        Returns: undefined
      }
      sign_out_device: { Args: { p_id: string }; Returns: undefined }
      skip_expense_bill: {
        Args: { p_bill: string; p_due: string }
        Returns: string
      }
      staff_access_text: {
        Args: {
          p_location: string
          p_roles: Database["public"]["Enums"]["app_role"][]
        }
        Returns: string
      }
      staff_add: {
        Args: {
          p_email: string
          p_location?: string
          p_roles: Database["public"]["Enums"]["app_role"][]
        }
        Returns: string
      }
      staff_apply: {
        Args: {
          p_location: string
          p_roles: Database["public"]["Enums"]["app_role"][]
          p_user: string
        }
        Returns: undefined
      }
      staff_cancel_invite: { Args: { p_email: string }; Returns: undefined }
      staff_check_choice: {
        Args: {
          p_location: string
          p_roles: Database["public"]["Enums"]["app_role"][]
        }
        Returns: undefined
      }
      staff_log: {
        Args: {
          p_action: string
          p_by: string
          p_detail: string
          p_email: string
          p_user: string
        }
        Returns: undefined
      }
      staff_remove: { Args: { p_user: string }; Returns: undefined }
      staff_require_admin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      staff_results: {
        Args: { p_month: string }
        Returns: {
          cash_difference: number
          closings: number
          discounts: number
          sale_count: number
          sales_total: number
          user_id: string
        }[]
      }
      staff_role_label: {
        Args: { p_roles: Database["public"]["Enums"]["app_role"][] }
        Returns: string
      }
      staff_set_discount_limit: {
        Args: { p_email: string; p_max: number }
        Returns: undefined
      }
      staff_set_paused: {
        Args: { p_paused: boolean; p_user: string }
        Returns: undefined
      }
      staff_team: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          last_seen: string
          location_id: string
          phone: string
          roles: Database["public"]["Enums"]["app_role"][]
          since: string
          state: string
          user_id: string
        }[]
      }
      staff_update: {
        Args: {
          p_location: string
          p_name: string
          p_phone: string
          p_roles: Database["public"]["Enums"]["app_role"][]
          p_user: string
        }
        Returns: undefined
      }
      start_drive_run: {
        Args: { p_automatic?: boolean; p_kind: string }
        Returns: undefined
      }
      start_stock_count: {
        Args: { p_category_id?: string; p_location_id: string }
        Returns: string
      }
      studio_post_results: {
        Args: { p_ids: string[] }
        Returns: {
          post_id: string
          sold_after: number
          sold_before: number
        }[]
      }
      studio_product_activity: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          last_post: string
          planned: boolean
          product_id: string
          restocked_at: string
          slow: boolean
        }[]
      }
      supabase_usage: {
        Args: Record<PropertyKey, never>
        Returns: {
          allowed: number
          item: string
          used: number
        }[]
      }
      take_credit_payment: {
        Args: {
          p_amount: number
          p_batch: string
          p_method: string
          p_note?: string
          p_orders: string[]
          p_reference?: string
        }
        Returns: Json
      }
      take_invoice_payment: {
        Args: {
          p_amount: number
          p_id: string
          p_invoice: string
          p_method: string
          p_reference?: string
        }
        Returns: number
      }
      team_egift_cards: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          balance: number
          buyer_email: string | null
          buyer_name: string
          buyer_phone: string | null
          code: string
          created_at: string
          expires_at: string
          id: string
          payment_approved: boolean
          payment_approved_at: string | null
          payment_approved_by: string | null
          payment_method: string
          payment_reference: string | null
          payment_status: string
          personal_message: string | null
          purchase_emailed_at: string | null
          recipient_email: string | null
          recipient_name: string
          recipient_phone: string | null
          refused_at: string | null
          refused_by: string | null
          refused_reason: string | null
          reminded_at: string | null
          sold_location_id: string | null
          status: string
          to_send: boolean
          updated_at: string
          view_key: string
        }[]
        SetofOptions: {
          from: "*"
          to: "gift_vouchers"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      terminate_active_session: { Args: { _id: string }; Returns: undefined }
      transfer_stock: {
        Args: {
          p_from_location: string
          p_product_id: string
          p_quantity: number
          p_to_location: string
        }
        Returns: undefined
      }
      transfer_variant_stock: {
        Args: {
          p_from_location: string
          p_quantity: number
          p_to_location: string
          p_variant_id: string
        }
        Returns: undefined
      }
      unsubscribe_campaign_recipient: {
        Args: { p_token: string }
        Returns: string
      }
      unsubscribe_newsletter: { Args: { p_email: string }; Returns: undefined }
      user_assigned_location: { Args: { _uid: string }; Returns: string }
      validate_voucher: {
        Args: { voucher_code: string }
        Returns: {
          balance: number
          code: string
          expires_at: string
          id: string
          status: string
        }[]
      }
      vat_on_top: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "staff" | "customer" | "stock_manager"
      calendar_event_status: "pending" | "completed" | "cancelled"
      calendar_event_type:
        | "reminder"
        | "task"
        | "delivery"
        | "invoice"
        | "marketing"
        | "staff"
        | "operations"
        | "holiday"
        | "customer"
      calendar_priority: "low" | "medium" | "high" | "urgent"
      calendar_recurrence: "daily" | "weekly" | "monthly" | "yearly"
      calendar_task_category:
        | "marketing"
        | "operations"
        | "stock"
        | "finance"
        | "staff"
        | "other"
      calendar_task_status: "todo" | "in_progress" | "completed" | "cancelled"
      delivery_method: "ship" | "pickup"
      document_status:
        | "draft"
        | "sent"
        | "paid"
        | "overdue"
        | "cancelled"
        | "accepted"
        | "declined"
        | "expired"
      document_type: "invoice" | "proforma" | "receipt" | "quote"
      order_status:
        | "pending"
        | "processing"
        | "shipped"
        | "delivered"
        | "cancelled"
      payment_method:
        | "cash"
        | "card"
        | "mtn_momo"
        | "airtel_money"
        | "stripe"
        | "voucher"
        | "bank_transfer"
      payment_status: "unpaid" | "partial" | "paid" | "refunded"
      po_status: "draft" | "sent" | "received" | "cancelled"
      sale_channel: "online" | "in_store"
      stock_movement_type:
        | "sale"
        | "restock"
        | "adjustment"
        | "return"
        | "transfer"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "staff", "customer", "stock_manager"],
      calendar_event_status: ["pending", "completed", "cancelled"],
      calendar_event_type: [
        "reminder",
        "task",
        "delivery",
        "invoice",
        "marketing",
        "staff",
        "operations",
        "holiday",
        "customer",
      ],
      calendar_priority: ["low", "medium", "high", "urgent"],
      calendar_recurrence: ["daily", "weekly", "monthly", "yearly"],
      calendar_task_category: [
        "marketing",
        "operations",
        "stock",
        "finance",
        "staff",
        "other",
      ],
      calendar_task_status: ["todo", "in_progress", "completed", "cancelled"],
      delivery_method: ["ship", "pickup"],
      document_status: [
        "draft",
        "sent",
        "paid",
        "overdue",
        "cancelled",
        "accepted",
        "declined",
        "expired",
      ],
      document_type: ["invoice", "proforma", "receipt", "quote"],
      order_status: [
        "pending",
        "processing",
        "shipped",
        "delivered",
        "cancelled",
      ],
      payment_method: [
        "cash",
        "card",
        "mtn_momo",
        "airtel_money",
        "stripe",
        "voucher",
        "bank_transfer",
      ],
      payment_status: ["unpaid", "partial", "paid", "refunded"],
      po_status: ["draft", "sent", "received", "cancelled"],
      sale_channel: ["online", "in_store"],
      stock_movement_type: [
        "sale",
        "restock",
        "adjustment",
        "return",
        "transfer",
      ],
    },
  },
} as const
