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
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      account_balances: {
        Row: {
          account_id: string
          asset: string
          balance: number
          cost_base: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          asset: string
          balance?: number
          cost_base?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string
          asset?: string
          balance?: number
          cost_base?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_balances_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_balances_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
        ]
      }
      accounts: {
        Row: {
          archived_at: string | null
          asset: string
          color: string
          created_at: string
          deleted_at: string | null
          icon: string
          id: string
          include_in_net_worth: boolean
          is_liquid: boolean
          low_balance_threshold_base: number
          name: string
          opening_balance: number
          server_seq: number
          show_on_home: boolean
          sort_order: number
          template_id: string | null
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          asset: string
          color: string
          created_at?: string
          deleted_at?: string | null
          icon: string
          id?: string
          include_in_net_worth?: boolean
          is_liquid?: boolean
          low_balance_threshold_base?: number
          name: string
          opening_balance?: number
          server_seq: number
          show_on_home?: boolean
          sort_order?: number
          template_id?: string | null
          type: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          archived_at?: string | null
          asset?: string
          color?: string
          created_at?: string
          deleted_at?: string | null
          icon?: string
          id?: string
          include_in_net_worth?: boolean
          is_liquid?: boolean
          low_balance_threshold_base?: number
          name?: string
          opening_balance?: number
          server_seq?: number
          show_on_home?: boolean
          sort_order?: number
          template_id?: string | null
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "accounts_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "accounts_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "asset_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage: {
        Row: {
          created_at: string
          id: string
          kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      allowed_emails: {
        Row: {
          added_by: string | null
          created_at: string
          email: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          email: string
          note?: string | null
        }
        Update: {
          added_by?: string | null
          created_at?: string
          email?: string
          note?: string | null
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          allowlist_enabled: boolean
          id: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allowlist_enabled?: boolean
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allowlist_enabled?: boolean
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      asset_templates: {
        Row: {
          active: boolean
          color: string
          default_asset: string
          icon: string
          id: string
          name: string
          sort_order: number
          type: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          color: string
          default_asset: string
          icon: string
          id?: string
          name: string
          sort_order?: number
          type: string
        }
        Update: {
          active?: boolean
          color?: string
          default_asset?: string
          icon?: string
          id?: string
          name?: string
          sort_order?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_templates_default_asset_fkey"
            columns: ["default_asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
        ]
      }
      assets: {
        Row: {
          binance_symbol: string | null
          code: string
          kind: string
          market_symbol: string | null
          name: string
          quote_currency: string | null
          scale: number
        }
        ComputedFields: never
        Insert: {
          binance_symbol?: string | null
          code: string
          kind: string
          market_symbol?: string | null
          name: string
          quote_currency?: string | null
          scale: number
        }
        Update: {
          binance_symbol?: string | null
          code?: string
          kind?: string
          market_symbol?: string | null
          name?: string
          quote_currency?: string | null
          scale?: number
        }
        Relationships: []
      }
      budget_alert_log: {
        Row: {
          budget_id: string
          created_at: string
          id: number
          sent_at: string | null
          threshold: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          budget_id: string
          created_at?: string
          id?: never
          sent_at?: string | null
          threshold: number
          user_id: string
        }
        Update: {
          budget_id?: string
          created_at?: string
          id?: never
          sent_at?: string | null
          threshold?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_alert_log_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_items: {
        Row: {
          amount_base: number
          category_id: string
          created_at: string
          deleted_at: string | null
          id: string
          kind: string
          month: string
          note: string | null
          occurrence_count: number | null
          recurring_rule_id: string | null
          server_seq: number
          source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_base: number
          category_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: string
          month: string
          note?: string | null
          occurrence_count?: number | null
          recurring_rule_id?: string | null
          server_seq: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          amount_base?: number
          category_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: string
          month?: string
          note?: string | null
          occurrence_count?: number | null
          recurring_rule_id?: string | null
          server_seq?: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_items_recurring_rule_id_fkey"
            columns: ["recurring_rule_id"]
            isOneToOne: false
            referencedRelation: "recurring_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      budgets: {
        Row: {
          amount_base: number
          category_id: string | null
          created_at: string
          deleted_at: string | null
          id: string
          month: string
          rollover_base: number
          server_seq: number
          source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_base: number
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          month: string
          rollover_base?: number
          server_seq: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          amount_base?: number
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          month?: string
          rollover_base?: number
          server_seq?: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "budgets_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          archived_at: string | null
          color: string
          created_at: string
          default_account_id: string | null
          deleted_at: string | null
          icon: string
          id: string
          kind: string
          name: string
          parent_id: string | null
          server_seq: number
          sort_order: number
          system_key: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          color: string
          created_at?: string
          default_account_id?: string | null
          deleted_at?: string | null
          icon: string
          id?: string
          kind: string
          name: string
          parent_id?: string | null
          server_seq: number
          sort_order?: number
          system_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          archived_at?: string | null
          color?: string
          created_at?: string
          default_account_id?: string | null
          deleted_at?: string | null
          icon?: string
          id?: string
          kind?: string
          name?: string
          parent_id?: string | null
          server_seq?: number
          sort_order?: number
          system_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_default_account_id_fkey"
            columns: ["default_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      category_rules: {
        Row: {
          category_id: string
          created_at: string
          deleted_at: string | null
          hits: number
          id: string
          last_used_at: string
          pattern: string
          server_seq: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          deleted_at?: string | null
          hits?: number
          id?: string
          last_used_at?: string
          pattern: string
          server_seq: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          category_id?: string
          created_at?: string
          deleted_at?: string | null
          hits?: number
          id?: string
          last_used_at?: string
          pattern?: string
          server_seq?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_rules_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      connectors: {
        Row: {
          account_id: string
          config: NonNullable<Json>
          created_at: string
          deleted_at: string | null
          display_name: string
          enabled: boolean
          external_id: string | null
          funding_account_id: string | null
          id: string
          last_synced_at: string | null
          provider: string
          server_seq: number
          updated_at: string
          user_id: string
          watermark_ms: number
        }
        ComputedFields: never
        Insert: {
          account_id: string
          config?: NonNullable<Json>
          created_at?: string
          deleted_at?: string | null
          display_name: string
          enabled?: boolean
          external_id?: string | null
          funding_account_id?: string | null
          id: string
          last_synced_at?: string | null
          provider: string
          server_seq?: number
          updated_at?: string
          user_id?: string
          watermark_ms: number
        }
        Update: {
          account_id?: string
          config?: NonNullable<Json>
          created_at?: string
          deleted_at?: string | null
          display_name?: string
          enabled?: boolean
          external_id?: string | null
          funding_account_id?: string | null
          id?: string
          last_synced_at?: string | null
          provider?: string
          server_seq?: number
          updated_at?: string
          user_id?: string
          watermark_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "connectors_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "connectors_funding_account_id_fkey"
            columns: ["funding_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          name: string
          phone: string | null
          server_seq: number
          source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          name: string
          phone?: string | null
          server_seq: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          name?: string
          phone?: string | null
          server_seq?: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      crypto_prices: {
        Row: {
          fetched_at: string
          price_usdt: number
          symbol: string
        }
        ComputedFields: never
        Insert: {
          fetched_at?: string
          price_usdt: number
          symbol: string
        }
        Update: {
          fetched_at?: string
          price_usdt?: number
          symbol?: string
        }
        Relationships: []
      }
      daily_totals: {
        Row: {
          category_id: string
          day: string
          kind: string
          total_base: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          day: string
          kind: string
          total_base?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          category_id?: string
          day?: string
          kind?: string
          total_base?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_totals_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      default_categories: {
        Row: {
          color: string
          icon: string
          id: string
          kind: string
          name: string
          parent_id: string | null
          sort_order: number
          system_key: string | null
        }
        ComputedFields: never
        Insert: {
          color: string
          icon: string
          id?: string
          kind: string
          name: string
          parent_id?: string | null
          sort_order?: number
          system_key?: string | null
        }
        Update: {
          color?: string
          icon?: string
          id?: string
          kind?: string
          name?: string
          parent_id?: string | null
          sort_order?: number
          system_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "default_categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "default_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      disbursement_items: {
        Row: {
          contact_id: string | null
          created_at: string
          deleted_at: string | null
          due_at: string | null
          id: string
          note: string | null
          planned_amount: number
          receivable_id: string
          recipient_name: string
          server_seq: number
          sort_order: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          id?: string
          note?: string | null
          planned_amount: number
          receivable_id: string
          recipient_name: string
          server_seq: number
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          id?: string
          note?: string | null
          planned_amount?: number
          receivable_id?: string
          recipient_name?: string
          server_seq?: number
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "disbursement_items_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disbursement_items_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_presets: {
        Row: {
          active: boolean
          asset: string
          created_at: string
          id: string
          kind: string
          name: string
          params: NonNullable<Json>
          sort_order: number
          template_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          asset: string
          created_at?: string
          id?: string
          kind: string
          name: string
          params: NonNullable<Json>
          sort_order?: number
          template_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          asset?: string
          created_at?: string
          id?: string
          kind?: string
          name?: string
          params?: NonNullable<Json>
          sort_order?: number
          template_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_presets_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fee_presets_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "asset_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      fx_rates: {
        Row: {
          base: string
          fetched_at: string
          quote: string
          rate: number
          source: string
        }
        ComputedFields: never
        Insert: {
          base: string
          fetched_at?: string
          quote: string
          rate: number
          source: string
        }
        Update: {
          base?: string
          fetched_at?: string
          quote?: string
          rate?: number
          source?: string
        }
        Relationships: []
      }
      loan_reminder_log: {
        Row: {
          created_at: string
          due_date: string
          id: string
          kind: string
          loan_id: string
          sent_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          due_date: string
          id?: string
          kind: string
          loan_id: string
          sent_at?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string
          due_date?: string
          id?: string
          kind?: string
          loan_id?: string
          sent_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_reminder_log_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
        ]
      }
      loans: {
        Row: {
          account_id: string | null
          asset: string
          contact_id: string
          created_at: string
          deleted_at: string | null
          direction: string
          due_at: string | null
          id: string
          interest: Json | null
          note: string | null
          opened_at: string
          principal: number
          server_seq: number
          split_expense_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          asset: string
          contact_id: string
          created_at?: string
          deleted_at?: string | null
          direction: string
          due_at?: string | null
          id?: string
          interest?: Json | null
          note?: string | null
          opened_at?: string
          principal: number
          server_seq: number
          split_expense_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          account_id?: string | null
          asset?: string
          contact_id?: string
          created_at?: string
          deleted_at?: string | null
          direction?: string
          due_at?: string | null
          id?: string
          interest?: Json | null
          note?: string | null
          opened_at?: string
          principal?: number
          server_seq?: number
          split_expense_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loans_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "loans_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_split_expense_id_fkey"
            columns: ["split_expense_id"]
            isOneToOne: false
            referencedRelation: "split_expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_totals: {
        Row: {
          category_id: string
          kind: string
          month: string
          total_base: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          kind: string
          month: string
          total_base?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          category_id?: string
          kind?: string
          month?: string
          total_base?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "monthly_totals_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      net_worth_snapshots: {
        Row: {
          accounts_base: number
          day: string
          payables_base: number
          receivables_base: number
          total_base: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accounts_base?: number
          day: string
          payables_base?: number
          receivables_base?: number
          total_base: number
          updated_at?: string
          user_id: string
        }
        Update: {
          accounts_base?: number
          day?: string
          payables_base?: number
          receivables_base?: number
          total_base?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_apps: {
        Row: {
          account_id: string
          app_name: string
          created_at: string
          deleted_at: string | null
          enabled: boolean
          id: string
          label: string | null
          package_name: string
          server_seq: number
          updated_at: string
          user_id: string
          watermark_ms: number
        }
        ComputedFields: never
        Insert: {
          account_id: string
          app_name: string
          created_at?: string
          deleted_at?: string | null
          enabled?: boolean
          id: string
          label?: string | null
          package_name: string
          server_seq?: number
          updated_at?: string
          user_id?: string
          watermark_ms: number
        }
        Update: {
          account_id?: string
          app_name?: string
          created_at?: string
          deleted_at?: string | null
          enabled?: boolean
          id?: string
          label?: string | null
          package_name?: string
          server_seq?: number
          updated_at?: string
          user_id?: string
          watermark_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "notification_apps_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          cloud_ai_enabled: boolean
          created_at: string
          display_currency: string
          display_name: string | null
          id: string
          low_cash_threshold_base: number
          onboarding_completed_at: string | null
          sms_parse_mode: string
          theme: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cloud_ai_enabled?: boolean
          created_at?: string
          display_currency?: string
          display_name?: string | null
          id: string
          low_cash_threshold_base?: number
          onboarding_completed_at?: string | null
          sms_parse_mode?: string
          theme?: string
          updated_at?: string
        }
        Update: {
          cloud_ai_enabled?: boolean
          created_at?: string
          display_currency?: string
          display_name?: string | null
          id?: string
          low_cash_threshold_base?: number
          onboarding_completed_at?: string | null
          sms_parse_mode?: string
          theme?: string
          updated_at?: string
        }
        Relationships: []
      }
      receivable_reminder_log: {
        Row: {
          created_at: string
          due_date: string
          id: string
          kind: string
          receivable_id: string
          sent_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          due_date: string
          id?: string
          kind: string
          receivable_id: string
          sent_at?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string
          due_date?: string
          id?: string
          kind?: string
          receivable_id?: string
          sent_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "receivable_reminder_log_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id"]
          },
        ]
      }
      receivables: {
        Row: {
          asset: string
          category_id: string
          contact_id: string | null
          created_at: string
          deleted_at: string | null
          expected_amount: number
          expected_at: string | null
          id: string
          is_direct_income: boolean
          note: string | null
          payer_name: string | null
          server_seq: number
          settled_at: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset: string
          category_id: string
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          expected_amount: number
          expected_at?: string | null
          id?: string
          is_direct_income?: boolean
          note?: string | null
          payer_name?: string | null
          server_seq: number
          settled_at?: string | null
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          asset?: string
          category_id?: string
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          expected_amount?: number
          expected_at?: string | null
          id?: string
          is_direct_income?: boolean
          note?: string | null
          payer_name?: string | null
          server_seq?: number
          settled_at?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "receivables_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "receivables_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      recurring_reminder_log: {
        Row: {
          created_at: string
          due_date: string
          id: string
          kind: string
          recurring_rule_id: string
          sent_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          due_date: string
          id?: string
          kind: string
          recurring_rule_id: string
          sent_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          due_date?: string
          id?: string
          kind?: string
          recurring_rule_id?: string
          sent_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recurring_reminder_log_recurring_rule_id_fkey"
            columns: ["recurring_rule_id"]
            isOneToOne: false
            referencedRelation: "recurring_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      recurring_rules: {
        Row: {
          account_id: string
          amount: number
          asset: string
          by_monthday: number | null
          by_weekday: number[] | null
          category_id: string
          created_at: string
          deleted_at: string | null
          ends_at: string | null
          freq: string
          id: string
          interval_count: number
          interval_unit: string
          kind: string
          last_due_date: string | null
          last_posted_at: string | null
          mode: string
          next_due_date: string
          note: string
          occurrence_count: number
          paused_at: string | null
          remaining_occurrences: number | null
          remind_days_before: number
          server_seq: number
          tags: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          amount: number
          asset: string
          by_monthday?: number | null
          by_weekday?: number[] | null
          category_id: string
          created_at?: string
          deleted_at?: string | null
          ends_at?: string | null
          freq: string
          id: string
          interval_count?: number
          interval_unit?: string
          kind: string
          last_due_date?: string | null
          last_posted_at?: string | null
          mode?: string
          next_due_date: string
          note: string
          occurrence_count?: number
          paused_at?: string | null
          remaining_occurrences?: number | null
          remind_days_before?: number
          server_seq: number
          tags?: string[]
          updated_at?: string
          user_id?: string
        }
        Update: {
          account_id?: string
          amount?: number
          asset?: string
          by_monthday?: number | null
          by_weekday?: number[] | null
          category_id?: string
          created_at?: string
          deleted_at?: string | null
          ends_at?: string | null
          freq?: string
          id?: string
          interval_count?: number
          interval_unit?: string
          kind?: string
          last_due_date?: string | null
          last_posted_at?: string | null
          mode?: string
          next_due_date?: string
          note?: string
          occurrence_count?: number
          paused_at?: string | null
          remaining_occurrences?: number | null
          remind_days_before?: number
          server_seq?: number
          tags?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recurring_rules_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_rules_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "recurring_rules_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      report_insights: {
        Row: {
          context_hash: string
          created_at: string
          model: string
          month: string
          text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          context_hash: string
          created_at?: string
          model: string
          month: string
          text: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          context_hash?: string
          created_at?: string
          model?: string
          month?: string
          text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      rollover_decisions: {
        Row: {
          accepted: boolean
          amount_base: number
          category_id: string | null
          created_at: string
          deleted_at: string | null
          from_month: string
          id: string
          server_seq: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted: boolean
          amount_base: number
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          from_month: string
          id?: string
          server_seq: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          accepted?: boolean
          amount_base?: number
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          from_month?: string
          id?: string
          server_seq?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rollover_decisions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_imports: {
        Row: {
          account_id: string | null
          ai_confidence: string | null
          ai_reason: string | null
          amount: number | null
          android_sms_id: string | null
          asset: string | null
          category_id: string | null
          connector_id: string | null
          connector_meta: Json | null
          contact_id: string | null
          created_at: string
          deleted_at: string | null
          disbursement_item_id: string | null
          fee: number
          id: string
          kind: string | null
          loan_direction: string | null
          loan_id: string | null
          notification_app_id: string | null
          parse_method: string
          peer_account_id: string | null
          raw_body: string | null
          receivable_id: string | null
          received_at: string
          recurring_rule_id: string | null
          sender_address: string
          sender_id: string | null
          server_seq: number
          sms_hash: string
          source_type: string
          status: string
          title: string | null
          transaction_id: string | null
          transfer_direction: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          ai_confidence?: string | null
          ai_reason?: string | null
          amount?: number | null
          android_sms_id?: string | null
          asset?: string | null
          category_id?: string | null
          connector_id?: string | null
          connector_meta?: Json | null
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          disbursement_item_id?: string | null
          fee?: number
          id: string
          kind?: string | null
          loan_direction?: string | null
          loan_id?: string | null
          notification_app_id?: string | null
          parse_method?: string
          peer_account_id?: string | null
          raw_body?: string | null
          receivable_id?: string | null
          received_at: string
          recurring_rule_id?: string | null
          sender_address: string
          sender_id?: string | null
          server_seq?: number
          sms_hash: string
          source_type?: string
          status: string
          title?: string | null
          transaction_id?: string | null
          transfer_direction?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          account_id?: string | null
          ai_confidence?: string | null
          ai_reason?: string | null
          amount?: number | null
          android_sms_id?: string | null
          asset?: string | null
          category_id?: string | null
          connector_id?: string | null
          connector_meta?: Json | null
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          disbursement_item_id?: string | null
          fee?: number
          id?: string
          kind?: string | null
          loan_direction?: string | null
          loan_id?: string | null
          notification_app_id?: string | null
          parse_method?: string
          peer_account_id?: string | null
          raw_body?: string | null
          receivable_id?: string | null
          received_at?: string
          recurring_rule_id?: string | null
          sender_address?: string
          sender_id?: string | null
          server_seq?: number
          sms_hash?: string
          source_type?: string
          status?: string
          title?: string | null
          transaction_id?: string | null
          transfer_direction?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_imports_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_connector_id_fkey"
            columns: ["connector_id"]
            isOneToOne: false
            referencedRelation: "connectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_disbursement_item_id_fkey"
            columns: ["disbursement_item_id"]
            isOneToOne: false
            referencedRelation: "disbursement_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_notification_app_id_fkey"
            columns: ["notification_app_id"]
            isOneToOne: false
            referencedRelation: "notification_apps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_peer_account_id_fkey"
            columns: ["peer_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_recurring_rule_id_fkey"
            columns: ["recurring_rule_id"]
            isOneToOne: false
            referencedRelation: "recurring_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_imports_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "sms_senders"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_senders: {
        Row: {
          account_id: string
          created_at: string
          deleted_at: string | null
          enabled: boolean
          id: string
          label: string | null
          normalized_address: string
          sender_address: string
          server_seq: number
          updated_at: string
          user_id: string
          watermark_ms: number
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          deleted_at?: string | null
          enabled?: boolean
          id: string
          label?: string | null
          normalized_address: string
          sender_address: string
          server_seq?: number
          updated_at?: string
          user_id?: string
          watermark_ms: number
        }
        Update: {
          account_id?: string
          created_at?: string
          deleted_at?: string | null
          enabled?: boolean
          id?: string
          label?: string | null
          normalized_address?: string
          sender_address?: string
          server_seq?: number
          updated_at?: string
          user_id?: string
          watermark_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "sms_senders_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      split_expenses: {
        Row: {
          account_id: string
          asset: string
          category_id: string
          created_at: string
          deleted_at: string | null
          due_at: string | null
          group_id: string
          id: string
          my_share: number
          note: string
          occurred_at: string
          server_seq: number
          split_mode: string
          total_amount: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          asset: string
          category_id: string
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          group_id: string
          id?: string
          my_share: number
          note: string
          occurred_at?: string
          server_seq: number
          split_mode: string
          total_amount: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          account_id?: string
          asset?: string
          category_id?: string
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          group_id?: string
          id?: string
          my_share?: number
          note?: string
          occurred_at?: string
          server_seq?: number
          split_mode?: string
          total_amount?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "split_expenses_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "split_expenses_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "split_expenses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_prices: {
        Row: {
          currency: string
          fetched_at: string
          price: number
          symbol: string
        }
        ComputedFields: never
        Insert: {
          currency: string
          fetched_at?: string
          price: number
          symbol: string
        }
        Update: {
          currency?: string
          fetched_at?: string
          price?: number
          symbol?: string
        }
        Relationships: []
      }
      tags: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          name: string
          server_seq: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          name: string
          server_seq: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          name?: string
          server_seq?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      transaction_tags: {
        Row: {
          created_at: string
          deleted_at: string | null
          server_seq: number
          tag_id: string
          transaction_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          server_seq: number
          tag_id: string
          transaction_id: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          server_seq?: number
          tag_id?: string
          transaction_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transaction_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_tags_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions: {
        Row: {
          account_id: string
          amount: number
          asset: string
          base_amount: number
          category_id: string | null
          created_at: string
          deleted_at: string | null
          disbursement_item_id: string | null
          group_id: string | null
          id: string
          kind: string
          loan_amount: number | null
          loan_id: string | null
          merchant: string | null
          note: string | null
          occurred_at: string
          rate_to_base: number | null
          realized_pnl_base: number | null
          receivable_id: string | null
          recurring_rule_id: string | null
          server_seq: number
          source: string
          split_expense_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          amount: number
          asset: string
          base_amount: number
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          disbursement_item_id?: string | null
          group_id?: string | null
          id?: string
          kind: string
          loan_amount?: number | null
          loan_id?: string | null
          merchant?: string | null
          note?: string | null
          occurred_at?: string
          rate_to_base?: number | null
          realized_pnl_base?: number | null
          receivable_id?: string | null
          recurring_rule_id?: string | null
          server_seq: number
          source?: string
          split_expense_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          account_id?: string
          amount?: number
          asset?: string
          base_amount?: number
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          disbursement_item_id?: string | null
          group_id?: string | null
          id?: string
          kind?: string
          loan_amount?: number | null
          loan_id?: string | null
          merchant?: string | null
          note?: string | null
          occurred_at?: string
          rate_to_base?: number | null
          realized_pnl_base?: number | null
          receivable_id?: string | null
          recurring_rule_id?: string | null
          server_seq?: number
          source?: string
          split_expense_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_asset_fkey"
            columns: ["asset"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "transactions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_disbursement_item_id_fkey"
            columns: ["disbursement_item_id"]
            isOneToOne: false
            referencedRelation: "disbursement_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_recurring_rule_id_fkey"
            columns: ["recurring_rule_id"]
            isOneToOne: false
            referencedRelation: "recurring_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_split_expense_id_fkey"
            columns: ["split_expense_id"]
            isOneToOne: false
            referencedRelation: "split_expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      user_ai_settings: {
        Row: {
          gemini_api_key: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          gemini_api_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          gemini_api_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_revoke_sessions_for_email: {
        Args: { p_email: string }
        Returns: number
      }
      admin_user_stats: {
        Args: { p_user_ids: string[] }
        Returns: {
          accounts_count: number
          budgets_count: number
          contacts_count: number
          loans_count: number
          transactions_count: number
          user_id: string
        }[]
      }
      base_rate: { Args: { p_asset: string }; Returns: number }
      before_user_created_hook: { Args: { event: Json }; Returns: Json }
      budget_spent: {
        Args: { p_category_id: string; p_month: string; p_user_id: string }
        Returns: number
      }
      bump_account_balance: {
        Args: {
          p_account_id: string
          p_asset: string
          p_delta: number
          p_user_id: string
        }
        Returns: undefined
      }
      bump_totals: {
        Args: {
          p_at: string
          p_category_id: string
          p_delta: number
          p_kind: string
          p_user_id: string
        }
        Returns: undefined
      }
      category_recent_accounts: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_id: string
          category_id: string
          used_at: string
        }[]
      }
      complete_onboarding: {
        Args: {
          p_account_name: string
          p_cloud_ai_enabled: boolean
          p_display_currency: string
          p_display_name: string
          p_opening_balance: string
          p_sms_parse_mode?: string
          p_template_id: string
          p_theme: string
        }
        Returns: undefined
      }
      compute_next_due_date: {
        Args: {
          p_by_monthday?: number
          p_by_weekday?: number[]
          p_current: string
          p_freq: string
          p_interval: number
          p_unit: string
        }
        Returns: string
      }
      confirm_recurring_occurrence: {
        Args: {
          p_account_id: string
          p_amount: string
          p_asset?: string
          p_note: string
          p_occurred_at: string
          p_rate_to_base?: string
          p_rule_id: string
          p_tx_id: string
          p_updated_at: string
        }
        Returns: boolean
      }
      create_account: {
        Args: {
          p_asset?: string
          p_color: string
          p_icon: string
          p_is_liquid?: boolean
          p_low_balance_threshold_base?: string
          p_name: string
          p_opening_balance: string
          p_template_id: string
          p_type?: string
        }
        Returns: string
      }
      create_category: {
        Args: {
          p_color: string
          p_icon: string
          p_id: string
          p_kind: string
          p_name: string
          p_parent_id: string
        }
        Returns: string
      }
      create_direct_income_with_disbursement: {
        Args: {
          p_account_id: string
          p_category_id: string
          p_group_id: string
          p_hold_tx_id: string
          p_income_tx_id: string
          p_items?: Json
          p_note: string
          p_occurred_at: string
          p_pay_account_id?: string
          p_pay_now?: boolean
          p_rate_to_base?: string
          p_receivable_id: string
          p_tags: string[]
          p_total_amount: string
          p_updated_at?: string
        }
        Returns: boolean
      }
      custom_access_token_hook: { Args: { event: Json }; Returns: Json }
      decide_rollovers: {
        Args: { p_from_month: string; p_items: Json; p_updated_at: string }
        Returns: undefined
      }
      delete_budget: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_budget_item: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_contact: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_disbursement: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_loan: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_receivable: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_receivable_receipt: {
        Args: { p_group_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_recurring_rule: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_repayment: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_split_expense: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_trade: {
        Args: { p_group_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_transaction: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      delete_transfer: {
        Args: { p_group_id: string; p_updated_at: string }
        Returns: boolean
      }
      dhaka_day: { Args: { p_at: string }; Returns: string }
      dhaka_month: { Args: { p_at: string }; Returns: string }
      import_contacts: {
        Args: { p_items: Json; p_updated_at: string }
        Returns: number
      }
      invoke_refresh_rates: { Args: { p_only: string }; Returns: undefined }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      learn_category_rules: {
        Args: { p_category_id: string; p_patterns: string[]; p_used_at: string }
        Returns: undefined
      }
      list_transactions: {
        Args: {
          p_account_ids?: string[]
          p_category_ids?: string[]
          p_cursor_at?: string
          p_cursor_id?: string
          p_end: string
          p_kinds?: string[]
          p_limit?: number
          p_max_base?: string
          p_min_base?: string
          p_search?: string
          p_start: string
          p_tag_ids?: string[]
        }
        Returns: {
          account_id: string
          amount: string
          asset: string
          base_amount: string
          category_id: string
          disbursement_item_id: string
          group_id: string
          group_kind: string
          id: string
          kind: string
          loan_id: string
          note: string
          occurred_at: string
          peer_account_id: string
          peer_amount: string
          peer_asset: string
          rate_to_base: string
          realized_pnl_base: string
          receivable_id: string
          recurring_rule_id: string
          source: string
          split_expense_id: string
          tags: Json
          updated_at: string
        }[]
      }
      move_category_parent: {
        Args: { p_id: string; p_parent_id?: string }
        Returns: undefined
      }
      process_due_recurring_rules: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      queue_budget_alerts: {
        Args: { p_category_id: string; p_user_id: string }
        Returns: undefined
      }
      quick_add_defaults: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          kind: string
        }[]
      }
      recalc_category_budget: {
        Args: { p_category_id: string; p_month: string; p_user_id: string }
        Returns: undefined
      }
      recompute_crypto_cost_basis: {
        Args: { p_account_id: string; p_asset: string }
        Returns: undefined
      }
      reconcile_account: {
        Args: {
          p_account_id: string
          p_actual_balance: string
          p_asset?: string
          p_note?: string
          p_rate_to_base?: string
        }
        Returns: undefined
      }
      record_disbursement: {
        Args: {
          p_account_id: string
          p_amount: string
          p_disbursement_item_id: string
          p_fee_amount?: string
          p_fee_id?: string
          p_id: string
          p_note?: string
          p_occurred_at?: string
          p_rate_to_base?: string
          p_receivable_id: string
          p_updated_at?: string
        }
        Returns: boolean
      }
      record_receivable_receipt: {
        Args: {
          p_account_id: string
          p_group_id: string
          p_hold_amount: string
          p_hold_tx_id: string
          p_income_amount: string
          p_income_tx_id: string
          p_note: string
          p_occurred_at: string
          p_rate_to_base?: string
          p_receivable_id: string
          p_updated_at?: string
        }
        Returns: boolean
      }
      reorder_accounts: { Args: { p_ids: string[] }; Returns: undefined }
      reorder_asset_templates: { Args: { p_ids: string[] }; Returns: undefined }
      reorder_categories: { Args: { p_ids: string[] }; Returns: undefined }
      reorder_default_categories: {
        Args: { p_ids: string[] }
        Returns: undefined
      }
      reorder_fee_presets: { Args: { p_ids: string[] }; Returns: undefined }
      reset_user_data: { Args: Record<PropertyKey, never>; Returns: undefined }
      resolve_account_asset: {
        Args: {
          p_account: Omit<
            Database["public"]["Tables"]["accounts"]["Row"],
            Database["public"]["Tables"]["accounts"]["ComputedFields"]
          >
          p_asset?: string
        }
        Returns: string
      }
      resolve_rate_to_base: {
        Args: { p_asset: string; p_rate: string }
        Returns: number
      }
      restore_contact: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_disbursement: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_loan: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_receivable: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_receivable_receipt: {
        Args: { p_group_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_recurring_rule: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_repayment: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_split_expense: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_trade: {
        Args: { p_group_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_transaction: {
        Args: { p_id: string; p_updated_at: string }
        Returns: boolean
      }
      restore_transfer: {
        Args: { p_group_id: string; p_updated_at: string }
        Returns: boolean
      }
      seed_user_categories: { Args: { p_user_id: string }; Returns: undefined }
      set_category_archived: {
        Args: { p_archived: boolean; p_id: string }
        Returns: undefined
      }
      set_category_default_account: {
        Args: { p_account_id?: string; p_category_id: string }
        Returns: undefined
      }
      set_recurring_rule_paused: {
        Args: { p_id: string; p_paused: boolean; p_updated_at: string }
        Returns: boolean
      }
      set_transaction_tags: {
        Args: {
          p_tags: string[]
          p_transaction_id: string
          p_updated_at: string
        }
        Returns: undefined
      }
      settle_receivable_variance: {
        Args: {
          p_account_id: string
          p_occurred_at?: string
          p_receivable_id: string
          p_updated_at?: string
        }
        Returns: boolean
      }
      skip_recurring_occurrence: {
        Args: { p_rule_id: string; p_updated_at: string }
        Returns: boolean
      }
      snapshot_all_net_worth: { Args: { p_day?: string }; Returns: undefined }
      to_base: { Args: { p_amount: number; p_asset: string }; Returns: number }
      to_base_at: {
        Args: { p_amount: number; p_asset: string; p_rate: number }
        Returns: number
      }
      update_category: {
        Args: { p_color: string; p_icon: string; p_id: string; p_name: string }
        Returns: undefined
      }
      upsert_budget_items: {
        Args: { p_items: Json; p_month: string; p_updated_at: string }
        Returns: undefined
      }
      upsert_budgets: {
        Args: { p_items: Json; p_month: string; p_updated_at: string }
        Returns: undefined
      }
      upsert_contact: {
        Args: {
          p_id: string
          p_name: string
          p_phone: string
          p_source: string
          p_updated_at: string
        }
        Returns: boolean
      }
      upsert_loan: {
        Args: {
          p_account_id: string
          p_asset?: string
          p_contact_id: string
          p_direction: string
          p_due_at: string
          p_fee_amount?: string
          p_fee_id?: string
          p_id: string
          p_note: string
          p_opened_at: string
          p_principal: string
          p_rate_to_base?: string
          p_source?: string
          p_tx_id: string
          p_updated_at: string
        }
        Returns: boolean
      }
      upsert_net_worth_snapshot: {
        Args: {
          p_accounts_base?: string
          p_day: string
          p_payables_base?: string
          p_receivables_base?: string
          p_total_base: string
        }
        Returns: undefined
      }
      upsert_receivable: {
        Args: {
          p_asset: string
          p_category_id: string
          p_contact_id: string
          p_expected_amount: string
          p_expected_at: string
          p_id: string
          p_items: Json
          p_note: string
          p_payer_name: string
          p_title: string
          p_updated_at: string
        }
        Returns: boolean
      }
      upsert_recurring_rule: {
        Args: {
          p_account_id: string
          p_amount: string
          p_asset?: string
          p_by_monthday: number
          p_by_weekday: number[]
          p_category_id: string
          p_ends_at: string
          p_freq: string
          p_id: string
          p_interval_count: number
          p_interval_unit: string
          p_kind: string
          p_mode: string
          p_next_due_date: string
          p_note: string
          p_remaining_occurrences: number
          p_remind_days_before: number
          p_tags: string[]
          p_updated_at: string
        }
        Returns: boolean
      }
      upsert_repayment: {
        Args: {
          p_account_id: string
          p_amount: string
          p_close_loan?: boolean
          p_fee_amount?: string
          p_fee_id?: string
          p_id: string
          p_loan_amount?: string
          p_loan_id: string
          p_note: string
          p_occurred_at: string
          p_rate_to_base?: string
          p_source?: string
          p_updated_at: string
          p_writeoff_id?: string
        }
        Returns: boolean
      }
      upsert_split_expense: {
        Args: {
          p_account_id: string
          p_category_id: string
          p_due_at?: string
          p_expense_tx_id: string
          p_fee_amount?: string
          p_fee_tx_id: string
          p_group_id: string
          p_id: string
          p_my_share: string
          p_note?: string
          p_occurred_at?: string
          p_participants?: Json
          p_rate_to_base?: string
          p_split_mode?: string
          p_tags?: string[]
          p_total_amount: string
          p_updated_at?: string
        }
        Returns: boolean
      }
      upsert_trade: {
        Args: {
          p_amount: string
          p_fee_amount: string
          p_fee_id: string
          p_from_account_id: string
          p_from_asset: string
          p_from_rate?: string
          p_group_id: string
          p_in_id: string
          p_note: string
          p_occurred_at: string
          p_out_id: string
          p_received_amount: string
          p_source?: string
          p_to_account_id: string
          p_to_asset: string
          p_to_rate?: string
          p_updated_at: string
        }
        Returns: boolean
      }
      upsert_transaction: {
        Args: {
          p_account_id: string
          p_amount: string
          p_asset?: string
          p_category_id: string
          p_fee_amount?: string
          p_fee_id?: string
          p_id: string
          p_kind: string
          p_note: string
          p_occurred_at: string
          p_rate_to_base?: string
          p_source?: string
          p_tags: string[]
          p_updated_at: string
        }
        Returns: boolean
      }
      upsert_transfer: {
        Args: {
          p_amount: string
          p_fee_amount: string
          p_fee_id: string
          p_fee_note?: string
          p_from_account_id: string
          p_from_asset?: string
          p_from_rate?: string
          p_group_id: string
          p_in_id: string
          p_note: string
          p_occurred_at: string
          p_out_id: string
          p_received_amount: string
          p_source?: string
          p_to_account_id: string
          p_to_asset?: string
          p_to_rate?: string
          p_updated_at: string
        }
        Returns: boolean
      }
      use_ai_quota: {
        Args: { p_daily_limit: number; p_kind: string }
        Returns: boolean
      }
      valid_fee_params: {
        Args: { p_kind: string; p_params: Json }
        Returns: boolean
      }
      writeoff_loan_remaining: {
        Args: {
          p_account_id: string
          p_id: string
          p_loan_id: string
          p_note: string
          p_occurred_at: string
          p_rate_to_base?: string
          p_source?: string
          p_updated_at: string
        }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
