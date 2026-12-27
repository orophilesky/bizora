export type RequirementStatus =
  | "Applicable"
  | "Conditional"
  | "Missing"
  | "Not applicable"
  | "Unresolved";

export type Requirement = {
  key: string;
  label: string;
  status: RequirementStatus;
  reason: string;
  source: string;
  verified: boolean;
};

export type DocumentItem = {
  key: string;
  label: string;
  status: "ready" | "missing" | "not-needed";
  source: string;
};

export type Pack = {
  category: string;
  category_basis: string;
  rule_source: string;
  requirements: Requirement[];
  documents: DocumentItem[];
  escalation: Array<{ note: string; source: string }>;
  mock_submission: {
    status: string;
    notice: string;
    category: string;
    source: string;
  };
  audit: Array<{ event: string; source: string; rule: string; value?: string }>;
};

export type Facts = {
  activity?: string;
  organisation_type?: string;
  investment_cr?: number;
  turnover_cr?: number;
  investment_unit?: "lakh" | "crore";
  turnover_unit?: "lakh" | "crore";
  pan?: string | null;
  aadhaar?: string | null;
  gstin?: string | null;
  gst_verified?: boolean;
  pan_verified?: boolean;
  aadhaar_verified?: boolean;
  already_registered?: boolean;
  supply_type?: "goods" | "services";
  state_category?: "normal" | "special";
  compulsory_registration?: boolean;
};
