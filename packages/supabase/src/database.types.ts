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
          name: string
          opening_balance: number
          server_seq: number
          sort_order: number
          template_id: string | null
          type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          archived_at?: string | null
          asset: string
          color: string
          created_at?: string
          deleted_at?: string | null
          icon: string
          id?: string
          include_in_net_worth?: boolean
          name: string
          opening_balance?: number
          server_seq: number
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
          name?: string
          opening_balance?: number
          server_seq?: number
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
          name: string
          scale: number
        }
        Insert: {
          binance_symbol?: string | null
          code: string
          kind: string
          name: string
          scale: number
        }
        Update: {
          binance_symbol?: string | null
          code?: string
          kind?: string
          name?: string
          scale?: number
        }
        Relationships: []
      }
      crypto_prices: {
        Row: {
          fetched_at: string
          price_usdt: number
          symbol: string
        }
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
      fx_rates: {
        Row: {
          base: string
          fetched_at: string
          quote: string
          rate: number
          source: string
        }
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
      profiles: {
        Row: {
          cloud_ai_enabled: boolean
          created_at: string
          display_currency: string
          display_name: string | null
          id: string
          onboarding_completed_at: string | null
          theme: string
          updated_at: string
        }
        Insert: {
          cloud_ai_enabled?: boolean
          created_at?: string
          display_currency?: string
          display_name?: string | null
          id: string
          onboarding_completed_at?: string | null
          theme?: string
          updated_at?: string
        }
        Update: {
          cloud_ai_enabled?: boolean
          created_at?: string
          display_currency?: string
          display_name?: string | null
          id?: string
          onboarding_completed_at?: string | null
          theme?: string
          updated_at?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          account_id: string
          amount: number
          asset: string
          base_amount: number
          created_at: string
          deleted_at: string | null
          group_id: string | null
          id: string
          kind: string
          note: string | null
          occurred_at: string
          rate_to_base: number | null
          server_seq: number
          source: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_id: string
          amount: number
          asset: string
          base_amount: number
          created_at?: string
          deleted_at?: string | null
          group_id?: string | null
          id?: string
          kind: string
          note?: string | null
          occurred_at?: string
          rate_to_base?: number | null
          server_seq: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          account_id?: string
          amount?: number
          asset?: string
          base_amount?: number
          created_at?: string
          deleted_at?: string | null
          group_id?: string | null
          id?: string
          kind?: string
          note?: string | null
          occurred_at?: string
          rate_to_base?: number | null
          server_seq?: number
          source?: string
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
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      base_rate: { Args: { p_asset: string }; Returns: number }
      bump_account_balance: {
        Args: {
          p_account_id: string
          p_asset: string
          p_delta: number
          p_user_id: string
        }
        Returns: undefined
      }
      complete_onboarding: {
        Args: {
          p_account_name: string
          p_cloud_ai_enabled: boolean
          p_display_currency: string
          p_display_name: string
          p_opening_balance: string
          p_template_id: string
          p_theme: string
        }
        Returns: undefined
      }
      create_account: {
        Args: {
          p_asset?: string
          p_color: string
          p_icon: string
          p_name: string
          p_opening_balance: string
          p_template_id: string
          p_type?: string
        }
        Returns: string
      }
      invoke_refresh_rates: { Args: { p_only: string }; Returns: undefined }
      is_admin: { Args: never; Returns: boolean }
      reconcile_account: {
        Args: {
          p_account_id: string
          p_actual_balance: string
          p_note?: string
        }
        Returns: undefined
      }
      reorder_accounts: { Args: { p_ids: string[] }; Returns: undefined }
      to_base: { Args: { p_amount: number; p_asset: string }; Returns: number }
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
