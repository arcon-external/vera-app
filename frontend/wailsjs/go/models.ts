export namespace auth {

	export class Service {


	    static createFrom(source: any = {}) {
	        return new Service(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);

	    }
	}

}

export namespace backend {

	export class ApprovalReviewDTO {
	    id: number;
	    requestId: number;
	    reviewerId: number;
	    reviewerName: string;
	    reviewerEmail: string;
	    decision: string;
	    feedback: string;
	    reviewedAt: string;

	    static createFrom(source: any = {}) {
	        return new ApprovalReviewDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.requestId = source["requestId"];
	        this.reviewerId = source["reviewerId"];
	        this.reviewerName = source["reviewerName"];
	        this.reviewerEmail = source["reviewerEmail"];
	        this.decision = source["decision"];
	        this.feedback = source["feedback"];
	        this.reviewedAt = source["reviewedAt"];
	    }
	}
	export class ApprovalRequestDTO {
	    id: number;
	    teamId?: number;
	    teamName: string;
	    documentType: string;
	    documentId: number;
	    documentLabel: string;
	    contentHash: string;
	    submittedBy: number;
	    submitterName: string;
	    submitterEmail: string;
	    submittedAt: string;
	    status: string;
	    decidedAt: string;
	    decidedBy?: number;
	    deciderName: string;
	    decisionFeedback: string;
	    reviews: ApprovalReviewDTO[];

	    static createFrom(source: any = {}) {
	        return new ApprovalRequestDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.teamId = source["teamId"];
	        this.teamName = source["teamName"];
	        this.documentType = source["documentType"];
	        this.documentId = source["documentId"];
	        this.documentLabel = source["documentLabel"];
	        this.contentHash = source["contentHash"];
	        this.submittedBy = source["submittedBy"];
	        this.submitterName = source["submitterName"];
	        this.submitterEmail = source["submitterEmail"];
	        this.submittedAt = source["submittedAt"];
	        this.status = source["status"];
	        this.decidedAt = source["decidedAt"];
	        this.decidedBy = source["decidedBy"];
	        this.deciderName = source["deciderName"];
	        this.decisionFeedback = source["decisionFeedback"];
	        this.reviews = this.convertValues(source["reviews"], ApprovalReviewDTO);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApprovalQueueDTO {
	    requests: ApprovalRequestDTO[];
	    pendingCount: number;

	    static createFrom(source: any = {}) {
	        return new ApprovalQueueDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.requests = this.convertValues(source["requests"], ApprovalRequestDTO);
	        this.pendingCount = source["pendingCount"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class ArchivedQuotationSubItem {
	    DisplayMarginAmount: string;
	    Description: string;
	    Details: string[];
	    DisplayMarginalizedTotal: string;
	    UoM: string;
	    DisplayMarginalizedUnit: string;
	    DisplayOriginalUnit: string;
	    DisplayOriginalTotal: string;
	    MarginAmount: number;
	    DiscountAmount: number;
	    ListUnitPrice: number;
	    SubNo: number;
	    OriginalUnitPrice: number;
	    OriginalTotal: number;
	    MarginalizedUnitPrice: number;
	    MarginalizedTotal: number;
	    Qty: number;
	    MarginPercent: number;
	    DiscountPercent: number;
	    MarginEnabled: boolean;
	    DiscountEnabled: boolean;

	    static createFrom(source: any = {}) {
	        return new ArchivedQuotationSubItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DisplayMarginAmount = source["DisplayMarginAmount"];
	        this.Description = source["Description"];
	        this.Details = source["Details"];
	        this.DisplayMarginalizedTotal = source["DisplayMarginalizedTotal"];
	        this.UoM = source["UoM"];
	        this.DisplayMarginalizedUnit = source["DisplayMarginalizedUnit"];
	        this.DisplayOriginalUnit = source["DisplayOriginalUnit"];
	        this.DisplayOriginalTotal = source["DisplayOriginalTotal"];
	        this.MarginAmount = source["MarginAmount"];
	        this.DiscountAmount = source["DiscountAmount"];
	        this.ListUnitPrice = source["ListUnitPrice"];
	        this.SubNo = source["SubNo"];
	        this.OriginalUnitPrice = source["OriginalUnitPrice"];
	        this.OriginalTotal = source["OriginalTotal"];
	        this.MarginalizedUnitPrice = source["MarginalizedUnitPrice"];
	        this.MarginalizedTotal = source["MarginalizedTotal"];
	        this.Qty = source["Qty"];
	        this.MarginPercent = source["MarginPercent"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	    }
	}
	export class ArchivedQuotationItem {
	    DisplayMarginAmount: string;
	    Description: string;
	    DisplayMarginalizedTotal: string;
	    UoM: string;
	    DisplayMarginalizedUnit: string;
	    DisplayUnitPrice: string;
	    DisplayOriginalTotal: string;
	    Subs: ArchivedQuotationSubItem[];
	    MarginAmount: number;
	    DiscountAmount: number;
	    ListUnitPrice: number;
	    ItemNo: number;
	    OriginalTotal: number;
	    MarginalizedUnitPrice: number;
	    UnitPrice: number;
	    MarginalizedTotal: number;
	    Qty: number;
	    MarginPercent: number;
	    DiscountPercent: number;
	    MarginEnabled: boolean;
	    DiscountEnabled: boolean;
	    ShowSubPrices: boolean;

	    static createFrom(source: any = {}) {
	        return new ArchivedQuotationItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DisplayMarginAmount = source["DisplayMarginAmount"];
	        this.Description = source["Description"];
	        this.DisplayMarginalizedTotal = source["DisplayMarginalizedTotal"];
	        this.UoM = source["UoM"];
	        this.DisplayMarginalizedUnit = source["DisplayMarginalizedUnit"];
	        this.DisplayUnitPrice = source["DisplayUnitPrice"];
	        this.DisplayOriginalTotal = source["DisplayOriginalTotal"];
	        this.Subs = this.convertValues(source["Subs"], ArchivedQuotationSubItem);
	        this.MarginAmount = source["MarginAmount"];
	        this.DiscountAmount = source["DiscountAmount"];
	        this.ListUnitPrice = source["ListUnitPrice"];
	        this.ItemNo = source["ItemNo"];
	        this.OriginalTotal = source["OriginalTotal"];
	        this.MarginalizedUnitPrice = source["MarginalizedUnitPrice"];
	        this.UnitPrice = source["UnitPrice"];
	        this.MarginalizedTotal = source["MarginalizedTotal"];
	        this.Qty = source["Qty"];
	        this.MarginPercent = source["MarginPercent"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.ShowSubPrices = source["ShowSubPrices"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ArchivedQuotation {
	    DisplayPpn: string;
	    DisplayOriginalGrand: string;
	    DisplayOriginalDiscount: string;
	    RecipientName: string;
	    RecipientAddress: string;
	    Incoterm: string;
	    HTMLSnapshot: string;
	    Note: string;
	    DisplayNett: string;
	    DisplayProfit: string;
	    DisplayMarginalizedAfterTax: string;
	    TaxZone: string;
	    TaxCategory: string;
	    TaxType: string;
	    ServiceCategory: string;
	    DisplayTax: string;
	    DisplayMarginalizedGrand: string;
	    DisplayMarginalizedDiscount: string;
	    DisplayMarginalizedSubtotal: string;
	    DisplayOriginalSubtotal: string;
	    CustomerAddress: string;
	    Items: ArchivedQuotationItem[];
	    AvailableRevisions: number[];
	    QuoteNumber: string;
	    CustomerName: string;
	    Subject: string;
	    Currency: string;
	    CreatedAt: string;
	    DisplayGrand: string;
	    ID: number;
	    GrandTotal: number;
	    RevisionNumber: number;
	    Closed: boolean;
	    OriginalGrand: number;
	    OriginalSubtotal: number;
	    MarginalizedAfterTax: number;
	    PpnAmount: number;
	    NettProfit: number;
	    MarginalizedSubtotal: number;
	    MarginalizedDiscount: number;
	    ProfitAmount: number;
	    OriginalDiscount: number;
	    TaxAmount: number;
	    MarginalizedGrand: number;
	    CustomerGrandTotal: number;
	    CustomerCode: number;
	    DisplayLeadTime: string;
	    LeadTimeYears: number;
	    LeadTimeMonths: number;
	    LeadTimeWeeks: number;
	    LeadTimeDays: number;
	    PaymentTermDays: number;
	    DiscountPercent: number;
	    ValidityDays: number;
	    TaxRateBps: number;
	    ClosedAt?: string;
	    ClosedByName: string;
	    ClosedReason: string;
	    ValidUntil?: string;
	    ExpiredUnclosed: boolean;
	    IssuedAt: string;
	    CanCorrectSameRevision: boolean;
	    SameRevisionCorrectionBlockedReason: string;

	    static createFrom(source: any = {}) {
	        return new ArchivedQuotation(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DisplayPpn = source["DisplayPpn"];
	        this.DisplayOriginalGrand = source["DisplayOriginalGrand"];
	        this.DisplayOriginalDiscount = source["DisplayOriginalDiscount"];
	        this.RecipientName = source["RecipientName"];
	        this.RecipientAddress = source["RecipientAddress"];
	        this.Incoterm = source["Incoterm"];
	        this.HTMLSnapshot = source["HTMLSnapshot"];
	        this.Note = source["Note"];
	        this.DisplayNett = source["DisplayNett"];
	        this.DisplayProfit = source["DisplayProfit"];
	        this.DisplayMarginalizedAfterTax = source["DisplayMarginalizedAfterTax"];
	        this.TaxZone = source["TaxZone"];
	        this.TaxCategory = source["TaxCategory"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.DisplayTax = source["DisplayTax"];
	        this.DisplayMarginalizedGrand = source["DisplayMarginalizedGrand"];
	        this.DisplayMarginalizedDiscount = source["DisplayMarginalizedDiscount"];
	        this.DisplayMarginalizedSubtotal = source["DisplayMarginalizedSubtotal"];
	        this.DisplayOriginalSubtotal = source["DisplayOriginalSubtotal"];
	        this.CustomerAddress = source["CustomerAddress"];
	        this.Items = this.convertValues(source["Items"], ArchivedQuotationItem);
	        this.AvailableRevisions = source["AvailableRevisions"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.CustomerName = source["CustomerName"];
	        this.Subject = source["Subject"];
	        this.Currency = source["Currency"];
	        this.CreatedAt = source["CreatedAt"];
	        this.DisplayGrand = source["DisplayGrand"];
	        this.ID = source["ID"];
	        this.GrandTotal = source["GrandTotal"];
	        this.RevisionNumber = source["RevisionNumber"];
	        this.Closed = source["Closed"];
	        this.OriginalGrand = source["OriginalGrand"];
	        this.OriginalSubtotal = source["OriginalSubtotal"];
	        this.MarginalizedAfterTax = source["MarginalizedAfterTax"];
	        this.PpnAmount = source["PpnAmount"];
	        this.NettProfit = source["NettProfit"];
	        this.MarginalizedSubtotal = source["MarginalizedSubtotal"];
	        this.MarginalizedDiscount = source["MarginalizedDiscount"];
	        this.ProfitAmount = source["ProfitAmount"];
	        this.OriginalDiscount = source["OriginalDiscount"];
	        this.TaxAmount = source["TaxAmount"];
	        this.MarginalizedGrand = source["MarginalizedGrand"];
	        this.CustomerGrandTotal = source["CustomerGrandTotal"];
	        this.CustomerCode = source["CustomerCode"];
	        this.DisplayLeadTime = source["DisplayLeadTime"];
	        this.LeadTimeYears = source["LeadTimeYears"];
	        this.LeadTimeMonths = source["LeadTimeMonths"];
	        this.LeadTimeWeeks = source["LeadTimeWeeks"];
	        this.LeadTimeDays = source["LeadTimeDays"];
	        this.PaymentTermDays = source["PaymentTermDays"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.ValidityDays = source["ValidityDays"];
	        this.TaxRateBps = source["TaxRateBps"];
	        this.ClosedAt = source["ClosedAt"];
	        this.ClosedByName = source["ClosedByName"];
	        this.ClosedReason = source["ClosedReason"];
	        this.ValidUntil = source["ValidUntil"];
	        this.ExpiredUnclosed = source["ExpiredUnclosed"];
	        this.IssuedAt = source["IssuedAt"];
	        this.CanCorrectSameRevision = source["CanCorrectSameRevision"];
	        this.SameRevisionCorrectionBlockedReason = source["SameRevisionCorrectionBlockedReason"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class ArchivedQuotationSummary {
	    QuoteNumber: string;
	    CustomerName: string;
	    Subject: string;
	    Currency: string;
	    CreatedAt: string;
	    DisplayGrand: string;
	    ID: number;
	    GrandTotal: number;
	    RevisionNumber: number;
	    Closed: boolean;

	    static createFrom(source: any = {}) {
	        return new ArchivedQuotationSummary(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuoteNumber = source["QuoteNumber"];
	        this.CustomerName = source["CustomerName"];
	        this.Subject = source["Subject"];
	        this.Currency = source["Currency"];
	        this.CreatedAt = source["CreatedAt"];
	        this.DisplayGrand = source["DisplayGrand"];
	        this.ID = source["ID"];
	        this.GrandTotal = source["GrandTotal"];
	        this.RevisionNumber = source["RevisionNumber"];
	        this.Closed = source["Closed"];
	    }
	}
	export class AuthUserDTO {
	    Email: string;
	    DisplayName: string;
	    Role: string;
	    LastLoginAt: string;
	    AvatarURL: string;
	    ID: number;
	    IsActive: boolean;
	    MustChangePassword: boolean;

	    static createFrom(source: any = {}) {
	        return new AuthUserDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Email = source["Email"];
	        this.DisplayName = source["DisplayName"];
	        this.Role = source["Role"];
	        this.LastLoginAt = source["LastLoginAt"];
	        this.AvatarURL = source["AvatarURL"];
	        this.ID = source["ID"];
	        this.IsActive = source["IsActive"];
	        this.MustChangePassword = source["MustChangePassword"];
	    }
	}
	export class CompanyDeleteResult {
	    Deleted: boolean;
	    OrganizationID: string;
	    OrganizationName: string;
	    StorageWarning: string;

	    static createFrom(source: any = {}) {
	        return new CompanyDeleteResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Deleted = source["Deleted"];
	        this.OrganizationID = source["OrganizationID"];
	        this.OrganizationName = source["OrganizationName"];
	        this.StorageWarning = source["StorageWarning"];
	    }
	}
	export class CompanyLabelEntry {
	    Key: string;
	    Value: string;
	    Default: string;
	    MaxLength: number;
	    Terms: boolean;

	    static createFrom(source: any = {}) {
	        return new CompanyLabelEntry(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Key = source["Key"];
	        this.Value = source["Value"];
	        this.Default = source["Default"];
	        this.MaxLength = source["MaxLength"];
	        this.Terms = source["Terms"];
	    }
	}
	export class CompanyLogo {
	    LogoBase64: string;
	    LogoMime: string;
	    BuiltIn: boolean;

	    static createFrom(source: any = {}) {
	        return new CompanyLogo(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.LogoBase64 = source["LogoBase64"];
	        this.LogoMime = source["LogoMime"];
	        this.BuiltIn = source["BuiltIn"];
	    }
	}
	export class CompanyProfile {
	    ThemeQDeep: string;
	    ThemePSoft: string;
	    Phone: string;
	    Email: string;
	    TaxID: string;
	    ThemePInk: string;
	    ThemeQSoft: string;
	    LegalName: string;
	    Address: string;
	    ThemeQInk: string;
	    ThemePDeep: string;
	    ThemePAccent: string;
	    ThemeQAccent: string;
	    Currency: string;
	    CanonicalUoM: string;
	    approvalRequired: boolean;
	    HasLogo: boolean;

	    static createFrom(source: any = {}) {
	        return new CompanyProfile(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ThemeQDeep = source["ThemeQDeep"];
	        this.ThemePSoft = source["ThemePSoft"];
	        this.Phone = source["Phone"];
	        this.Email = source["Email"];
	        this.TaxID = source["TaxID"];
	        this.ThemePInk = source["ThemePInk"];
	        this.ThemeQSoft = source["ThemeQSoft"];
	        this.LegalName = source["LegalName"];
	        this.Address = source["Address"];
	        this.ThemeQInk = source["ThemeQInk"];
	        this.ThemePDeep = source["ThemePDeep"];
	        this.ThemePAccent = source["ThemePAccent"];
	        this.ThemeQAccent = source["ThemeQAccent"];
	        this.Currency = source["Currency"];
	        this.CanonicalUoM = source["CanonicalUoM"];
	        this.approvalRequired = source["approvalRequired"];
	        this.HasLogo = source["HasLogo"];
	    }
	}
	export class CompanyUnit {
	    Value: string;
	    Label: string;

	    static createFrom(source: any = {}) {
	        return new CompanyUnit(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Value = source["Value"];
	        this.Label = source["Label"];
	    }
	}
	export class CreateCompanyInput {
	    creationKey: string;
	    companyName: string;
	    address: string;
	    currency: string;
	    logoBase64: string;
	    logoMime: string;
	    adminEmail: string;
	    adminDisplayName: string;
	    password: string;
	    remember: boolean;

	    static createFrom(source: any = {}) {
	        return new CreateCompanyInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.creationKey = source["creationKey"];
	        this.companyName = source["companyName"];
	        this.address = source["address"];
	        this.currency = source["currency"];
	        this.logoBase64 = source["logoBase64"];
	        this.logoMime = source["logoMime"];
	        this.adminEmail = source["adminEmail"];
	        this.adminDisplayName = source["adminDisplayName"];
	        this.password = source["password"];
	        this.remember = source["remember"];
	    }
	}
	export class CustomerPreviewItem {
	    Description: string;
	    DisplayDesc: string;
	    UoM: string;
	    DisplayOriginalUnitPrice: string;
	    DisplayOriginalTotal: string;
	    DisplayUnitPrice: string;
	    DisplayTotal: string;
	    DescriptionLines: quotation.DescriptionLine[];
	    OriginalUnitPrice: number;
	    OriginalTotal: number;
	    UnitPrice: number;
	    Total: number;
	    DiscountEnabled: boolean;
	    DiscountPercent: number;
	    No: number;
	    Qty: number;

	    static createFrom(source: any = {}) {
	        return new CustomerPreviewItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Description = source["Description"];
	        this.DisplayDesc = source["DisplayDesc"];
	        this.UoM = source["UoM"];
	        this.DisplayOriginalUnitPrice = source["DisplayOriginalUnitPrice"];
	        this.DisplayOriginalTotal = source["DisplayOriginalTotal"];
	        this.DisplayUnitPrice = source["DisplayUnitPrice"];
	        this.DisplayTotal = source["DisplayTotal"];
	        this.DescriptionLines = this.convertValues(source["DescriptionLines"], quotation.DescriptionLine);
	        this.OriginalUnitPrice = source["OriginalUnitPrice"];
	        this.OriginalTotal = source["OriginalTotal"];
	        this.UnitPrice = source["UnitPrice"];
	        this.Total = source["Total"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.No = source["No"];
	        this.Qty = source["Qty"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CustomerPreview {
	    Incoterm: string;
	    Subject: string;
	    Note: string;
	    RecipientName: string;
	    RecipientCompany: string;
	    RecipientAddress: string;
	    QuoteNumber: string;
	    Date: string;
	    ValidUntil: string;
	    DisplayPpnAmount: string;
	    DisplaySubTotal: string;
	    DisplayDiscountAmount: string;
	    DisplayGrandTotal: string;
	    Items: CustomerPreviewItem[];
	    SubTotal: number;
	    OriginalGrandTotal: number;
	    DiscountAmount: number;
	    GrandTotal: number;
	    PpnAmount: number;
	    OriginalSubTotal: number;
	    OriginalDiscountAmount: number;
	    RevisionID: number;
	    DiscountPercent: number;
	    DisplayLeadTime: string;
	    LeadTimeYears: number;
	    LeadTimeMonths: number;
	    LeadTimeWeeks: number;
	    LeadTimeDays: number;
	    Validity: number;
	    PaymentTerm: number;

	    static createFrom(source: any = {}) {
	        return new CustomerPreview(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Incoterm = source["Incoterm"];
	        this.Subject = source["Subject"];
	        this.Note = source["Note"];
	        this.RecipientName = source["RecipientName"];
	        this.RecipientCompany = source["RecipientCompany"];
	        this.RecipientAddress = source["RecipientAddress"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.Date = source["Date"];
	        this.ValidUntil = source["ValidUntil"];
	        this.DisplayPpnAmount = source["DisplayPpnAmount"];
	        this.DisplaySubTotal = source["DisplaySubTotal"];
	        this.DisplayDiscountAmount = source["DisplayDiscountAmount"];
	        this.DisplayGrandTotal = source["DisplayGrandTotal"];
	        this.Items = this.convertValues(source["Items"], CustomerPreviewItem);
	        this.SubTotal = source["SubTotal"];
	        this.OriginalGrandTotal = source["OriginalGrandTotal"];
	        this.DiscountAmount = source["DiscountAmount"];
	        this.GrandTotal = source["GrandTotal"];
	        this.PpnAmount = source["PpnAmount"];
	        this.OriginalSubTotal = source["OriginalSubTotal"];
	        this.OriginalDiscountAmount = source["OriginalDiscountAmount"];
	        this.RevisionID = source["RevisionID"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.DisplayLeadTime = source["DisplayLeadTime"];
	        this.LeadTimeYears = source["LeadTimeYears"];
	        this.LeadTimeMonths = source["LeadTimeMonths"];
	        this.LeadTimeWeeks = source["LeadTimeWeeks"];
	        this.LeadTimeDays = source["LeadTimeDays"];
	        this.Validity = source["Validity"];
	        this.PaymentTerm = source["PaymentTerm"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class DeletionChallengeDTO {
	    ChallengeID: string;
	    Letters: string;
	    ExpiresAt: string;
	    Fingerprint: string;

	    static createFrom(source: any = {}) {
	        return new DeletionChallengeDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ChallengeID = source["ChallengeID"];
	        this.Letters = source["Letters"];
	        this.ExpiresAt = source["ExpiresAt"];
	        this.Fingerprint = source["Fingerprint"];
	    }
	}
	export class DeletionChallengeInput {
	    TargetType: string;
	    TargetID: number;
	    Scope: string;
	    ExpectedFingerprint: string;

	    static createFrom(source: any = {}) {
	        return new DeletionChallengeInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.TargetType = source["TargetType"];
	        this.TargetID = source["TargetID"];
	        this.Scope = source["Scope"];
	        this.ExpectedFingerprint = source["ExpectedFingerprint"];
	    }
	}
	export class DeletionChangeDTO {
	    Field: string;
	    Label: string;
	    Before: string;
	    After: string;

	    static createFrom(source: any = {}) {
	        return new DeletionChangeDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Field = source["Field"];
	        this.Label = source["Label"];
	        this.Before = source["Before"];
	        this.After = source["After"];
	    }
	}
	export class DeletionRecordDTO {
	    Type: string;
	    UUID: string;
	    DocumentNumber: string;
	    SourceReference: string;
	    Label: string;
	    State: string;
	    Revisions: number[];
	    ID: number;
	    Version: number;
	    DocumentVersions: number;
	    HistoryEntries: number;

	    static createFrom(source: any = {}) {
	        return new DeletionRecordDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Type = source["Type"];
	        this.UUID = source["UUID"];
	        this.DocumentNumber = source["DocumentNumber"];
	        this.SourceReference = source["SourceReference"];
	        this.Label = source["Label"];
	        this.State = source["State"];
	        this.Revisions = source["Revisions"];
	        this.ID = source["ID"];
	        this.Version = source["Version"];
	        this.DocumentVersions = source["DocumentVersions"];
	        this.HistoryEntries = source["HistoryEntries"];
	    }
	}
	export class DeletionScopeDTO {
	    Scope: string;
	    UnavailableReason: string;
	    Removes: DeletionRecordDTO[];
	    Preserves: DeletionRecordDTO[];
	    Available: boolean;
	    RequiresChallenge: boolean;

	    static createFrom(source: any = {}) {
	        return new DeletionScopeDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Scope = source["Scope"];
	        this.UnavailableReason = source["UnavailableReason"];
	        this.Removes = this.convertValues(source["Removes"], DeletionRecordDTO);
	        this.Preserves = this.convertValues(source["Preserves"], DeletionRecordDTO);
	        this.Available = source["Available"];
	        this.RequiresChallenge = source["RequiresChallenge"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DeletionPreviewDTO {
	    TargetType: string;
	    TargetUUID: string;
	    DocumentNumber: string;
	    DocumentNumberLabel: string;
	    QuoteNumber: string;
	    PONumber: string;
	    CustomerName: string;
	    State: string;
	    Fingerprint: string;
	    Scopes: DeletionScopeDTO[];
	    TargetID: number;
	    Version: number;
	    SourceMissing: boolean;

	    static createFrom(source: any = {}) {
	        return new DeletionPreviewDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.TargetType = source["TargetType"];
	        this.TargetUUID = source["TargetUUID"];
	        this.DocumentNumber = source["DocumentNumber"];
	        this.DocumentNumberLabel = source["DocumentNumberLabel"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.PONumber = source["PONumber"];
	        this.CustomerName = source["CustomerName"];
	        this.State = source["State"];
	        this.Fingerprint = source["Fingerprint"];
	        this.Scopes = this.convertValues(source["Scopes"], DeletionScopeDTO);
	        this.TargetID = source["TargetID"];
	        this.Version = source["Version"];
	        this.SourceMissing = source["SourceMissing"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DeletionChangedDTO {
	    Preview?: DeletionPreviewDTO;
	    Changes: DeletionChangeDTO[];

	    static createFrom(source: any = {}) {
	        return new DeletionChangedDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Preview = this.convertValues(source["Preview"], DeletionPreviewDTO);
	        this.Changes = this.convertValues(source["Changes"], DeletionChangeDTO);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DeletionChallengeResult {
	    Challenge?: DeletionChallengeDTO;
	    Changed?: DeletionChangedDTO;

	    static createFrom(source: any = {}) {
	        return new DeletionChallengeResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Challenge = this.convertValues(source["Challenge"], DeletionChallengeDTO);
	        this.Changed = this.convertValues(source["Changed"], DeletionChangedDTO);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class DeletionConfirmInput {
	    TargetType: string;
	    TargetID: number;
	    Scope: string;
	    Reason: string;
	    TypedNumber: string;
	    ExpectedFingerprint: string;
	    ChallengeID: string;
	    ChallengeLetters: string;

	    static createFrom(source: any = {}) {
	        return new DeletionConfirmInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.TargetType = source["TargetType"];
	        this.TargetID = source["TargetID"];
	        this.Scope = source["Scope"];
	        this.Reason = source["Reason"];
	        this.TypedNumber = source["TypedNumber"];
	        this.ExpectedFingerprint = source["ExpectedFingerprint"];
	        this.ChallengeID = source["ChallengeID"];
	        this.ChallengeLetters = source["ChallengeLetters"];
	    }
	}
	export class DeletionOutcomeDTO {
	    Removed: DeletionRecordDTO[];
	    AuditIDs: number[];

	    static createFrom(source: any = {}) {
	        return new DeletionOutcomeDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Removed = this.convertValues(source["Removed"], DeletionRecordDTO);
	        this.AuditIDs = source["AuditIDs"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DeletionConfirmResult {
	    Outcome?: DeletionOutcomeDTO;
	    Changed?: DeletionChangedDTO;
	    ChallengeProblem: string;

	    static createFrom(source: any = {}) {
	        return new DeletionConfirmResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Outcome = this.convertValues(source["Outcome"], DeletionOutcomeDTO);
	        this.Changed = this.convertValues(source["Changed"], DeletionChangedDTO);
	        this.ChallengeProblem = source["ChallengeProblem"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class DeletionPreviewInput {
	    TargetType: string;
	    TargetID: number;

	    static createFrom(source: any = {}) {
	        return new DeletionPreviewInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.TargetType = source["TargetType"];
	        this.TargetID = source["TargetID"];
	    }
	}

	export class DeletionRequest {
	    Email: string;
	    DisplayName: string;
	    Status: string;
	    RequestedAt: string;
	    ID: number;
	    UserID: number;

	    static createFrom(source: any = {}) {
	        return new DeletionRequest(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Email = source["Email"];
	        this.DisplayName = source["DisplayName"];
	        this.Status = source["Status"];
	        this.RequestedAt = source["RequestedAt"];
	        this.ID = source["ID"];
	        this.UserID = source["UserID"];
	    }
	}

	export class DocumentApprovalStatusDTO {
	    approvalRequired: boolean;
	    effectiveStatus: string;
	    currentContentHash: string;
	    latest?: ApprovalRequestDTO;

	    static createFrom(source: any = {}) {
	        return new DocumentApprovalStatusDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.approvalRequired = source["approvalRequired"];
	        this.effectiveStatus = source["effectiveStatus"];
	        this.currentContentHash = source["currentContentHash"];
	        this.latest = this.convertValues(source["latest"], ApprovalRequestDTO);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DraftDTO {
	    Payload: string;
	    Subject: string;
	    CustomerName: string;
	    UpdatedAt: string;
	    Label: string;
	    Currency: string;
	    ID: number;
	    ItemCount: number;
	    CustomerID: number;

	    static createFrom(source: any = {}) {
	        return new DraftDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Payload = source["Payload"];
	        this.Subject = source["Subject"];
	        this.CustomerName = source["CustomerName"];
	        this.UpdatedAt = source["UpdatedAt"];
	        this.Label = source["Label"];
	        this.Currency = source["Currency"];
	        this.ID = source["ID"];
	        this.ItemCount = source["ItemCount"];
	        this.CustomerID = source["CustomerID"];
	    }
	}
	export class DraftSummaryDTO {
	    DisplayName: string;
	    Label: string;
	    Subject: string;
	    CustomerName: string;
	    UpdatedAt: string;
	    ID: number;
	    ItemCount: number;

	    static createFrom(source: any = {}) {
	        return new DraftSummaryDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DisplayName = source["DisplayName"];
	        this.Label = source["Label"];
	        this.Subject = source["Subject"];
	        this.CustomerName = source["CustomerName"];
	        this.UpdatedAt = source["UpdatedAt"];
	        this.ID = source["ID"];
	        this.ItemCount = source["ItemCount"];
	    }
	}
	export class DraftListPage {
	    Drafts: DraftSummaryDTO[];
	    Page: number;
	    PageSize: number;
	    Total: number;
	    TotalPages: number;

	    static createFrom(source: any = {}) {
	        return new DraftListPage(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Drafts = this.convertValues(source["Drafts"], DraftSummaryDTO);
	        this.Page = source["Page"];
	        this.PageSize = source["PageSize"];
	        this.Total = source["Total"];
	        this.TotalPages = source["TotalPages"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class EmailChangeRequest {
	    ProposedEmail: string;
	    Status: string;
	    RequestedAt: string;
	    ID: number;

	    static createFrom(source: any = {}) {
	        return new EmailChangeRequest(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ProposedEmail = source["ProposedEmail"];
	        this.Status = source["Status"];
	        this.RequestedAt = source["RequestedAt"];
	        this.ID = source["ID"];
	    }
	}
	export class EmailChangeResult {
	    Email: string;
	    PreviousEmail: string;

	    static createFrom(source: any = {}) {
	        return new EmailChangeResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Email = source["Email"];
	        this.PreviousEmail = source["PreviousEmail"];
	    }
	}
	export class EmailChangeRow {
	    Email: string;
	    DisplayName: string;
	    ProposedEmail: string;
	    Status: string;
	    RequestedAt: string;
	    ID: number;
	    UserID: number;

	    static createFrom(source: any = {}) {
	        return new EmailChangeRow(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Email = source["Email"];
	        this.DisplayName = source["DisplayName"];
	        this.ProposedEmail = source["ProposedEmail"];
	        this.Status = source["Status"];
	        this.RequestedAt = source["RequestedAt"];
	        this.ID = source["ID"];
	        this.UserID = source["UserID"];
	    }
	}
	export class HomeSummaryDTO {
	    month: string;
	    asOf: string;
	    currency: string;
	    quotationsIssued: number;
	    quotationsRevised: number;
	    quotedAmountMinor: number;
	    quotationsPerDay: number[];
	    purchaseOrdersReceived: number;

	    static createFrom(source: any = {}) {
	        return new HomeSummaryDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.month = source["month"];
	        this.asOf = source["asOf"];
	        this.currency = source["currency"];
	        this.quotationsIssued = source["quotationsIssued"];
	        this.quotationsRevised = source["quotationsRevised"];
	        this.quotedAmountMinor = source["quotedAmountMinor"];
	        this.quotationsPerDay = source["quotationsPerDay"];
	        this.purchaseOrdersReceived = source["purchaseOrdersReceived"];
	    }
	}
	export class InternalPreviewSubItem {
	    Description: string;
	    DisplayOriginalUnitPrice: string;
	    DisplayMarginAmount: string;
	    DisplayMarginalizedTotal: string;
	    DisplayMarginalizedUnit: string;
	    DisplayOriginalTotal: string;
	    SubNo: string;
	    UoM: string;
	    Details: string[];
	    Qty: number;
	    MarginPercent: number;
	    OriginalUnitPrice: number;
	    OriginalTotal: number;
	    MarginAmount: number;
	    MarginalizedUnitPrice: number;
	    MarginalizedTotal: number;
	    DiscountAmount: number;
	    ListUnitPrice: number;
	    DiscountPercent: number;
	    MarginEnabled: boolean;
	    DiscountEnabled: boolean;

	    static createFrom(source: any = {}) {
	        return new InternalPreviewSubItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Description = source["Description"];
	        this.DisplayOriginalUnitPrice = source["DisplayOriginalUnitPrice"];
	        this.DisplayMarginAmount = source["DisplayMarginAmount"];
	        this.DisplayMarginalizedTotal = source["DisplayMarginalizedTotal"];
	        this.DisplayMarginalizedUnit = source["DisplayMarginalizedUnit"];
	        this.DisplayOriginalTotal = source["DisplayOriginalTotal"];
	        this.SubNo = source["SubNo"];
	        this.UoM = source["UoM"];
	        this.Details = source["Details"];
	        this.Qty = source["Qty"];
	        this.MarginPercent = source["MarginPercent"];
	        this.OriginalUnitPrice = source["OriginalUnitPrice"];
	        this.OriginalTotal = source["OriginalTotal"];
	        this.MarginAmount = source["MarginAmount"];
	        this.MarginalizedUnitPrice = source["MarginalizedUnitPrice"];
	        this.MarginalizedTotal = source["MarginalizedTotal"];
	        this.DiscountAmount = source["DiscountAmount"];
	        this.ListUnitPrice = source["ListUnitPrice"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	    }
	}
	export class InternalPreviewItem {
	    DisplayOriginalUnitPrice: string;
	    DisplayMarginAmount: string;
	    DisplayMarginalizedTotal: string;
	    DisplayMarginBlended: string;
	    DisplayMarginalizedUnit: string;
	    Description: string;
	    DisplayOriginalTotal: string;
	    SubItems: InternalPreviewSubItem[];
	    SellTotal: number;
	    MarginalizedUnitPrice: number;
	    MarginalizedTotal: number;
	    OriginalTotal: number;
	    OriginalUnitPrice: number;
	    CostTotal: number;
	    SellUnit: number;
	    CostUnit: number;
	    MarginAmount: number;
	    MarginBlendedPercent: number;
	    No: number;
	    Qty: number;
	    MarginPercent: number;
	    DiscountPercent: number;
	    MarginEnabled: boolean;
	    DiscountEnabled: boolean;
	    MarginBlendedApprox: boolean;
	    ListUnitPrice: number;

	    static createFrom(source: any = {}) {
	        return new InternalPreviewItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DisplayOriginalUnitPrice = source["DisplayOriginalUnitPrice"];
	        this.DisplayMarginAmount = source["DisplayMarginAmount"];
	        this.DisplayMarginalizedTotal = source["DisplayMarginalizedTotal"];
	        this.DisplayMarginBlended = source["DisplayMarginBlended"];
	        this.DisplayMarginalizedUnit = source["DisplayMarginalizedUnit"];
	        this.Description = source["Description"];
	        this.DisplayOriginalTotal = source["DisplayOriginalTotal"];
	        this.SubItems = this.convertValues(source["SubItems"], InternalPreviewSubItem);
	        this.SellTotal = source["SellTotal"];
	        this.MarginalizedUnitPrice = source["MarginalizedUnitPrice"];
	        this.MarginalizedTotal = source["MarginalizedTotal"];
	        this.OriginalTotal = source["OriginalTotal"];
	        this.OriginalUnitPrice = source["OriginalUnitPrice"];
	        this.CostTotal = source["CostTotal"];
	        this.SellUnit = source["SellUnit"];
	        this.CostUnit = source["CostUnit"];
	        this.MarginAmount = source["MarginAmount"];
	        this.MarginBlendedPercent = source["MarginBlendedPercent"];
	        this.No = source["No"];
	        this.Qty = source["Qty"];
	        this.MarginPercent = source["MarginPercent"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.MarginBlendedApprox = source["MarginBlendedApprox"];
	        this.ListUnitPrice = source["ListUnitPrice"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class InternalBreakdown {
	    DisplayMarginalizedGrand: string;
	    DisplayNett: string;
	    TaxType: string;
	    ServiceCategory: string;
	    DisplayMarginalizedAfterTax: string;
	    DisplayPpn: string;
	    DisplayCost: string;
	    DisplaySell: string;
	    DisplayCostDisc: string;
	    DisplaySellDisc: string;
	    DisplayCostGrd: string;
	    DisplayGrand: string;
	    DisplayProfit: string;
	    DisplayTax: string;
	    DisplayMarginalizedDiscount: string;
	    DisplayRowDiscountTotal: string;
	    DisplayOriginalSubtotal: string;
	    DisplayOriginalDiscount: string;
	    DisplayOriginalGrand: string;
	    TaxLabel: string;
	    DisplayMarginalizedSubtotal: string;
	    Items: InternalPreviewItem[];
	    NettProfit: number;
	    TaxAmount: number;
	    SellSubtotal: number;
	    MarginalizedGrandAfterTax: number;
	    PpnAmount: number;
	    CostGrand: number;
	    GrandTotal: number;
	    ProfitAmount: number;
	    CostSubtotal: number;
	    DiscountSell: number;
	    DiscountCost: number;
	    MarginalizedGrand: number;
	    OriginalSubtotal: number;
	    OriginalDiscount: number;
	    OriginalGrand: number;
	    MarginalizedSubtotal: number;
	    MarginalizedDiscount: number;
	    RowDiscountTotal: number;
	    TaxRateBps: number;
	    DiscountPercent: number;

	    static createFrom(source: any = {}) {
	        return new InternalBreakdown(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DisplayMarginalizedGrand = source["DisplayMarginalizedGrand"];
	        this.DisplayNett = source["DisplayNett"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.DisplayMarginalizedAfterTax = source["DisplayMarginalizedAfterTax"];
	        this.DisplayPpn = source["DisplayPpn"];
	        this.DisplayCost = source["DisplayCost"];
	        this.DisplaySell = source["DisplaySell"];
	        this.DisplayCostDisc = source["DisplayCostDisc"];
	        this.DisplaySellDisc = source["DisplaySellDisc"];
	        this.DisplayCostGrd = source["DisplayCostGrd"];
	        this.DisplayGrand = source["DisplayGrand"];
	        this.DisplayProfit = source["DisplayProfit"];
	        this.DisplayTax = source["DisplayTax"];
	        this.DisplayMarginalizedDiscount = source["DisplayMarginalizedDiscount"];
	        this.DisplayRowDiscountTotal = source["DisplayRowDiscountTotal"];
	        this.DisplayOriginalSubtotal = source["DisplayOriginalSubtotal"];
	        this.DisplayOriginalDiscount = source["DisplayOriginalDiscount"];
	        this.DisplayOriginalGrand = source["DisplayOriginalGrand"];
	        this.TaxLabel = source["TaxLabel"];
	        this.DisplayMarginalizedSubtotal = source["DisplayMarginalizedSubtotal"];
	        this.Items = this.convertValues(source["Items"], InternalPreviewItem);
	        this.NettProfit = source["NettProfit"];
	        this.TaxAmount = source["TaxAmount"];
	        this.SellSubtotal = source["SellSubtotal"];
	        this.MarginalizedGrandAfterTax = source["MarginalizedGrandAfterTax"];
	        this.PpnAmount = source["PpnAmount"];
	        this.CostGrand = source["CostGrand"];
	        this.GrandTotal = source["GrandTotal"];
	        this.ProfitAmount = source["ProfitAmount"];
	        this.CostSubtotal = source["CostSubtotal"];
	        this.DiscountSell = source["DiscountSell"];
	        this.DiscountCost = source["DiscountCost"];
	        this.MarginalizedGrand = source["MarginalizedGrand"];
	        this.OriginalSubtotal = source["OriginalSubtotal"];
	        this.OriginalDiscount = source["OriginalDiscount"];
	        this.OriginalGrand = source["OriginalGrand"];
	        this.MarginalizedSubtotal = source["MarginalizedSubtotal"];
	        this.MarginalizedDiscount = source["MarginalizedDiscount"];
	        this.RowDiscountTotal = source["RowDiscountTotal"];
	        this.TaxRateBps = source["TaxRateBps"];
	        this.DiscountPercent = source["DiscountPercent"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class ListPageQuery {
	    Page: number;
	    PageSize: number;
	    Search: string;

	    static createFrom(source: any = {}) {
	        return new ListPageQuery(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Page = source["Page"];
	        this.PageSize = source["PageSize"];
	        this.Search = source["Search"];
	    }
	}
	export class ManagedClient {
	    Name: string;
	    PrimaryAddress: string;
	    ID: number;
	    QuotationCount: number;
	    Code: number;

	    static createFrom(source: any = {}) {
	        return new ManagedClient(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Name = source["Name"];
	        this.PrimaryAddress = source["PrimaryAddress"];
	        this.ID = source["ID"];
	        this.QuotationCount = source["QuotationCount"];
	        this.Code = source["Code"];
	    }
	}
	export class ManagedTeamMember {
	    email: string;
	    displayName: string;
	    userRole: string;
	    teamRole: string;
	    assignedAt: string;
	    teamId: number;
	    userId: number;
	    isActive: boolean;

	    static createFrom(source: any = {}) {
	        return new ManagedTeamMember(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.email = source["email"];
	        this.displayName = source["displayName"];
	        this.userRole = source["userRole"];
	        this.teamRole = source["teamRole"];
	        this.assignedAt = source["assignedAt"];
	        this.teamId = source["teamId"];
	        this.userId = source["userId"];
	        this.isActive = source["isActive"];
	    }
	}
	export class ManagedTeam {
	    name: string;
	    createdAt: string;
	    updatedAt: string;
	    members: ManagedTeamMember[];
	    id: number;

	    static createFrom(source: any = {}) {
	        return new ManagedTeam(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.createdAt = source["createdAt"];
	        this.updatedAt = source["updatedAt"];
	        this.members = this.convertValues(source["members"], ManagedTeamMember);
	        this.id = source["id"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class ManagedUser {
	    Email: string;
	    DisplayName: string;
	    Role: string;
	    LastLoginAt: string;
	    ID: number;
	    IsActive: boolean;
	    MustChangePassword: boolean;

	    static createFrom(source: any = {}) {
	        return new ManagedUser(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Email = source["Email"];
	        this.DisplayName = source["DisplayName"];
	        this.Role = source["Role"];
	        this.LastLoginAt = source["LastLoginAt"];
	        this.ID = source["ID"];
	        this.IsActive = source["IsActive"];
	        this.MustChangePassword = source["MustChangePassword"];
	    }
	}
	export class OwnDeletionRequest {
	    Status: string;
	    ID: number;

	    static createFrom(source: any = {}) {
	        return new OwnDeletionRequest(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Status = source["Status"];
	        this.ID = source["ID"];
	    }
	}
	export class POReconciliationHistoryEvent {
	    Kind: string;
	    SourceLineRef?: string;
	    POValue: any;
	    SourceValue: any;
	    Status: string;
	    Resolution?: string;
	    ActorID: number;
	    At: string;

	    static createFrom(source: any = {}) {
	        return new POReconciliationHistoryEvent(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Kind = source["Kind"];
	        this.SourceLineRef = source["SourceLineRef"];
	        this.POValue = source["POValue"];
	        this.SourceValue = source["SourceValue"];
	        this.Status = source["Status"];
	        this.Resolution = source["Resolution"];
	        this.ActorID = source["ActorID"];
	        this.At = source["At"];
	    }
	}
	export class POReconciliationItem {
	    Key: string;
	    Field: string;
	    Kind: string;
	    LineKey?: string;
	    SourceLineRef?: string;
	    Label: string;
	    POValue: any;
	    SourceValue: any;
	    Status: string;
	    Resolution?: string;
	    ActorID: number;
	    UpdatedAt: string;
	    History: POReconciliationHistoryEvent[];

	    static createFrom(source: any = {}) {
	        return new POReconciliationItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Key = source["Key"];
	        this.Field = source["Field"];
	        this.Kind = source["Kind"];
	        this.LineKey = source["LineKey"];
	        this.SourceLineRef = source["SourceLineRef"];
	        this.Label = source["Label"];
	        this.POValue = source["POValue"];
	        this.SourceValue = source["SourceValue"];
	        this.Status = source["Status"];
	        this.Resolution = source["Resolution"];
	        this.ActorID = source["ActorID"];
	        this.UpdatedAt = source["UpdatedAt"];
	        this.History = this.convertValues(source["History"], POReconciliationHistoryEvent);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POReconciliationLineIdentity {
	    Key: string;
	    ID?: number;
	    Removed: boolean;

	    static createFrom(source: any = {}) {
	        return new POReconciliationLineIdentity(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Key = source["Key"];
	        this.ID = source["ID"];
	        this.Removed = source["Removed"];
	    }
	}
	export class POReconciliationSession {
	    ID: number;
	    PurchaseOrderID: number;
	    SourceQuotationID: number;
	    SourceRevision: number;
	    POVersion: number;
	    Active: boolean;
	    ReadOnly: boolean;
	    CreatedBy: number;
	    CreatedAt: string;
	    UpdatedAt: string;
	    LineIdentities: POReconciliationLineIdentity[];
	    Items: POReconciliationItem[];

	    static createFrom(source: any = {}) {
	        return new POReconciliationSession(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.PurchaseOrderID = source["PurchaseOrderID"];
	        this.SourceQuotationID = source["SourceQuotationID"];
	        this.SourceRevision = source["SourceRevision"];
	        this.POVersion = source["POVersion"];
	        this.Active = source["Active"];
	        this.ReadOnly = source["ReadOnly"];
	        this.CreatedBy = source["CreatedBy"];
	        this.CreatedAt = source["CreatedAt"];
	        this.UpdatedAt = source["UpdatedAt"];
	        this.LineIdentities = this.convertValues(source["LineIdentities"], POReconciliationLineIdentity);
	        this.Items = this.convertValues(source["Items"], POReconciliationItem);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POReconciliationSessionRecord {
	    Generation: number;
	    SourceAvailable: boolean;
	    RepairCorrectionID?: number;
	    Session: POReconciliationSession;

	    static createFrom(source: any = {}) {
	        return new POReconciliationSessionRecord(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Generation = source["Generation"];
	        this.SourceAvailable = source["SourceAvailable"];
	        this.RepairCorrectionID = source["RepairCorrectionID"];
	        this.Session = this.convertValues(source["Session"], POReconciliationSession);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POReconciliationSessions {
	    PurchaseOrderID: number;
	    POVersion: number;
	    Sessions: POReconciliationSessionRecord[];

	    static createFrom(source: any = {}) {
	        return new POReconciliationSessions(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.PurchaseOrderID = source["PurchaseOrderID"];
	        this.POVersion = source["POVersion"];
	        this.Sessions = this.convertValues(source["Sessions"], POReconciliationSessionRecord);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POSourceActivePODTO {
	    ID: number;
	    State: string;

	    static createFrom(source: any = {}) {
	        return new POSourceActivePODTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.State = source["State"];
	    }
	}
	export class POSourceAvailabilityItemDTO {
	    QuotationItemNo: number;
	    QuotationSubNo?: number;
	    Label: string;
	    Description: string;
	    ParentDescription: string;
	    GroupKey: string;
	    DescriptionLines: string[];
	    UoM: string;
	    QuotedQuantityScaled: number;
	    BoughtQuantityScaled: number;
	    DraftQuantityScaled: number;
	    RemainingQuantityScaled: number;
	    OverBoughtQuantityScaled: number;
	    QuotedUnitPriceMinor: number;

	    static createFrom(source: any = {}) {
	        return new POSourceAvailabilityItemDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationItemNo = source["QuotationItemNo"];
	        this.QuotationSubNo = source["QuotationSubNo"];
	        this.Label = source["Label"];
	        this.Description = source["Description"];
	        this.ParentDescription = source["ParentDescription"];
	        this.GroupKey = source["GroupKey"];
	        this.DescriptionLines = source["DescriptionLines"];
	        this.UoM = source["UoM"];
	        this.QuotedQuantityScaled = source["QuotedQuantityScaled"];
	        this.BoughtQuantityScaled = source["BoughtQuantityScaled"];
	        this.DraftQuantityScaled = source["DraftQuantityScaled"];
	        this.RemainingQuantityScaled = source["RemainingQuantityScaled"];
	        this.OverBoughtQuantityScaled = source["OverBoughtQuantityScaled"];
	        this.QuotedUnitPriceMinor = source["QuotedUnitPriceMinor"];
	    }
	}
	export class POSourceAvailabilityDTO {
	    QuotationID: number;
	    RevisionNumber: number;
	    LatestRevision: number;
	    AllBought: boolean;
	    LegacyHeaderDiscount: boolean;
	    SavedPOCount: number;
	    DraftPOCount: number;
	    Closed: boolean;
	    ClosedAt?: string;
	    ClosedReason: string;
	    ValidUntil?: string;
	    ExpiredUnclosed: boolean;
	    Items: POSourceAvailabilityItemDTO[];

	    static createFrom(source: any = {}) {
	        return new POSourceAvailabilityDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationID = source["QuotationID"];
	        this.RevisionNumber = source["RevisionNumber"];
	        this.LatestRevision = source["LatestRevision"];
	        this.AllBought = source["AllBought"];
	        this.LegacyHeaderDiscount = source["LegacyHeaderDiscount"];
	        this.SavedPOCount = source["SavedPOCount"];
	        this.DraftPOCount = source["DraftPOCount"];
	        this.Closed = source["Closed"];
	        this.ClosedAt = source["ClosedAt"];
	        this.ClosedReason = source["ClosedReason"];
	        this.ValidUntil = source["ValidUntil"];
	        this.ExpiredUnclosed = source["ExpiredUnclosed"];
	        this.Items = this.convertValues(source["Items"], POSourceAvailabilityItemDTO);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class POSourceOccupancyDTO {
	    ActivePO?: POSourceActivePODTO;
	    QuotationID: number;
	    AllBought: boolean;
	    RemainingLeafCount: number;
	    SavedPOCount: number;
	    DraftPOCount: number;
	    LegacyHeaderDiscount: boolean;
	    Closed: boolean;
	    ClosedAt?: string;
	    ClosedReason: string;
	    ClosedByName: string;
	    ValidUntil?: string;
	    ExpiredUnclosed: boolean;

	    static createFrom(source: any = {}) {
	        return new POSourceOccupancyDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ActivePO = this.convertValues(source["ActivePO"], POSourceActivePODTO);
	        this.QuotationID = source["QuotationID"];
	        this.AllBought = source["AllBought"];
	        this.RemainingLeafCount = source["RemainingLeafCount"];
	        this.SavedPOCount = source["SavedPOCount"];
	        this.DraftPOCount = source["DraftPOCount"];
	        this.LegacyHeaderDiscount = source["LegacyHeaderDiscount"];
	        this.Closed = source["Closed"];
	        this.ClosedAt = source["ClosedAt"];
	        this.ClosedReason = source["ClosedReason"];
	        this.ClosedByName = source["ClosedByName"];
	        this.ValidUntil = source["ValidUntil"];
	        this.ExpiredUnclosed = source["ExpiredUnclosed"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POSourceQuotationDTO {
	    ActivePO?: POSourceActivePODTO;
	    QuoteNumber: string;
	    Subject: string;
	    CustomerName: string;
	    ID: number;
	    LatestRevision: number;
	    IssuedRevisionCount: number;
	    AllBought: boolean;
	    LeafCount: number;
	    RemainingLeafCount: number;
	    SavedPOCount: number;
	    DraftPOCount: number;
	    LegacyHeaderDiscount: boolean;
	    Closed: boolean;
	    ClosedAt?: string;
	    ClosedReason: string;
	    ValidUntil?: string;
	    ExpiredUnclosed: boolean;

	    static createFrom(source: any = {}) {
	        return new POSourceQuotationDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ActivePO = this.convertValues(source["ActivePO"], POSourceActivePODTO);
	        this.QuoteNumber = source["QuoteNumber"];
	        this.Subject = source["Subject"];
	        this.CustomerName = source["CustomerName"];
	        this.ID = source["ID"];
	        this.LatestRevision = source["LatestRevision"];
	        this.IssuedRevisionCount = source["IssuedRevisionCount"];
	        this.AllBought = source["AllBought"];
	        this.LeafCount = source["LeafCount"];
	        this.RemainingLeafCount = source["RemainingLeafCount"];
	        this.SavedPOCount = source["SavedPOCount"];
	        this.DraftPOCount = source["DraftPOCount"];
	        this.LegacyHeaderDiscount = source["LegacyHeaderDiscount"];
	        this.Closed = source["Closed"];
	        this.ClosedAt = source["ClosedAt"];
	        this.ClosedReason = source["ClosedReason"];
	        this.ValidUntil = source["ValidUntil"];
	        this.ExpiredUnclosed = source["ExpiredUnclosed"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POSourcePageDTO {
	    Quotations: POSourceQuotationDTO[];
	    Page: number;
	    PageSize: number;
	    Total: number;
	    TotalPages: number;

	    static createFrom(source: any = {}) {
	        return new POSourcePageDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Quotations = this.convertValues(source["Quotations"], POSourceQuotationDTO);
	        this.Page = source["Page"];
	        this.PageSize = source["PageSize"];
	        this.Total = source["Total"];
	        this.TotalPages = source["TotalPages"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POSourceQuery {
	    Search: string;
	    Page: number;
	    HideUsed: boolean;
	    Queue: string;
	    ExcludePOID: number;

	    static createFrom(source: any = {}) {
	        return new POSourceQuery(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Search = source["Search"];
	        this.Page = source["Page"];
	        this.HideUsed = source["HideUsed"];
	        this.Queue = source["Queue"];
	        this.ExcludePOID = source["ExcludePOID"];
	    }
	}

	export class POSourceRevisionDTO {
	    IssuedAt: string;
	    Revision: number;

	    static createFrom(source: any = {}) {
	        return new POSourceRevisionDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.IssuedAt = source["IssuedAt"];
	        this.Revision = source["Revision"];
	    }
	}
	export class POSourceRevisionsDTO {
	    QuoteNumber: string;
	    Subject: string;
	    CustomerName: string;
	    Revisions: POSourceRevisionDTO[];
	    QuotationID: number;

	    static createFrom(source: any = {}) {
	        return new POSourceRevisionsDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuoteNumber = source["QuoteNumber"];
	        this.Subject = source["Subject"];
	        this.CustomerName = source["CustomerName"];
	        this.Revisions = this.convertValues(source["Revisions"], POSourceRevisionDTO);
	        this.QuotationID = source["QuotationID"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class POSourceSelection {
	    QuotationID: number;
	    RevisionNumber: number;

	    static createFrom(source: any = {}) {
	        return new POSourceSelection(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationID = source["QuotationID"];
	        this.RevisionNumber = source["RevisionNumber"];
	    }
	}
	export class POSourceValidationDTO {
	    Reason: string;
	    QuotationID: number;
	    RevisionNumber: number;
	    Valid: boolean;

	    static createFrom(source: any = {}) {
	        return new POSourceValidationDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Reason = source["Reason"];
	        this.QuotationID = source["QuotationID"];
	        this.RevisionNumber = source["RevisionNumber"];
	        this.Valid = source["Valid"];
	    }
	}
	export class PurchaseOrderAggregateGroupDTO {
	    ID: number;
	    DisplayOrder: number;
	    Title: string;
	    OrderedQuantityScaled: number;
	    OrderedUoM: string;
	    ShowChildrenToCustomer: boolean;
	    TotalMinor: number;
	    DisplayUnitPriceMinor?: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderAggregateGroupDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.DisplayOrder = source["DisplayOrder"];
	        this.Title = source["Title"];
	        this.OrderedQuantityScaled = source["OrderedQuantityScaled"];
	        this.OrderedUoM = source["OrderedUoM"];
	        this.ShowChildrenToCustomer = source["ShowChildrenToCustomer"];
	        this.TotalMinor = source["TotalMinor"];
	        this.DisplayUnitPriceMinor = source["DisplayUnitPriceMinor"];
	    }
	}
	export class PurchaseOrderAggregateGroupInput {
	    Title: string;
	    OrderedQuantityScaled: number;
	    OrderedUoM: string;
	    ShowChildrenToCustomer: boolean;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderAggregateGroupInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Title = source["Title"];
	        this.OrderedQuantityScaled = source["OrderedQuantityScaled"];
	        this.OrderedUoM = source["OrderedUoM"];
	        this.ShowChildrenToCustomer = source["ShowChildrenToCustomer"];
	    }
	}
	export class PurchaseOrderBlankCreateInput {
	    ReceivedDate: string;
	    TaxZone: string;
	    TaxType: string;
	    ServiceCategory: string;
	    BusinessCategory: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderBlankCreateInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ReceivedDate = source["ReceivedDate"];
	        this.TaxZone = source["TaxZone"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.BusinessCategory = source["BusinessCategory"];
	    }
	}
	export class PurchaseOrderConflictDTO {
	    CurrentState: string;
	    UpdatedByName: string;
	    UpdatedAt: string;
	    CurrentVersion: number;
	    UpdatedBy: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderConflictDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.CurrentState = source["CurrentState"];
	        this.UpdatedByName = source["UpdatedByName"];
	        this.UpdatedAt = source["UpdatedAt"];
	        this.CurrentVersion = source["CurrentVersion"];
	        this.UpdatedBy = source["UpdatedBy"];
	    }
	}
	export class PurchaseOrderCorrectionAttachmentDTO {
	    SHA256: string;
	    Filename: string;
	    Version: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderCorrectionAttachmentDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.SHA256 = source["SHA256"];
	        this.Filename = source["Filename"];
	        this.Version = source["Version"];
	    }
	}
	export class PurchaseOrderCorrectionGroupDTO {
	    DisplayOrder: number;
	    Title: string;
	    OrderedQuantityScaled: number;
	    OrderedUoM: string;
	    ShowChildrenToCustomer: boolean;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderCorrectionGroupDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DisplayOrder = source["DisplayOrder"];
	        this.Title = source["Title"];
	        this.OrderedQuantityScaled = source["OrderedQuantityScaled"];
	        this.OrderedUoM = source["OrderedUoM"];
	        this.ShowChildrenToCustomer = source["ShowChildrenToCustomer"];
	    }
	}
	export class PurchaseOrderCorrectionItemDTO {
	    QuotationItemNo?: number;
	    QuotationSubNo?: number;
	    LineKind: string;
	    LineNumber: number;
	    Description: string;
	    QuantityScaled: number;
	    UoM: string;
	    UnitPriceMinor: number;
	    DiscountEnabled: boolean;
	    DiscountPercent: number;
	    GrossMinor: number;
	    DiscountMinor: number;
	    NetMinor: number;
	    GroupKey: string;
	    ParentDescription: string;
	    DescriptionLines: string[];
	    AggregateGroupOrder: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderCorrectionItemDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationItemNo = source["QuotationItemNo"];
	        this.QuotationSubNo = source["QuotationSubNo"];
	        this.LineKind = source["LineKind"];
	        this.LineNumber = source["LineNumber"];
	        this.Description = source["Description"];
	        this.QuantityScaled = source["QuantityScaled"];
	        this.UoM = source["UoM"];
	        this.UnitPriceMinor = source["UnitPriceMinor"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.GrossMinor = source["GrossMinor"];
	        this.DiscountMinor = source["DiscountMinor"];
	        this.NetMinor = source["NetMinor"];
	        this.GroupKey = source["GroupKey"];
	        this.ParentDescription = source["ParentDescription"];
	        this.DescriptionLines = source["DescriptionLines"];
	        this.AggregateGroupOrder = source["AggregateGroupOrder"];
	    }
	}
	export class PurchaseOrderSourceRepairDecisionDTO {
	    Key: string;
	    Choice: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderSourceRepairDecisionDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Key = source["Key"];
	        this.Choice = source["Choice"];
	    }
	}
	export class PurchaseOrderSourceRepairDTO {
	    PreviousQuoteNumber: string;
	    PreviousCustomerName: string;
	    NewQuoteNumber: string;
	    NewCustomerName: string;
	    Decisions: PurchaseOrderSourceRepairDecisionDTO[];
	    PreviousQuotationID: number;
	    PreviousSourceRevision: number;
	    PreviousCustomerID: number;
	    NewQuotationID: number;
	    NewSourceRevision: number;
	    NewCustomerID: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderSourceRepairDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.PreviousQuoteNumber = source["PreviousQuoteNumber"];
	        this.PreviousCustomerName = source["PreviousCustomerName"];
	        this.NewQuoteNumber = source["NewQuoteNumber"];
	        this.NewCustomerName = source["NewCustomerName"];
	        this.Decisions = this.convertValues(source["Decisions"], PurchaseOrderSourceRepairDecisionDTO);
	        this.PreviousQuotationID = source["PreviousQuotationID"];
	        this.PreviousSourceRevision = source["PreviousSourceRevision"];
	        this.PreviousCustomerID = source["PreviousCustomerID"];
	        this.NewQuotationID = source["NewQuotationID"];
	        this.NewSourceRevision = source["NewSourceRevision"];
	        this.NewCustomerID = source["NewCustomerID"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderCorrectionDTO {
	    Attachment?: PurchaseOrderCorrectionAttachmentDTO;
	    Repair?: PurchaseOrderSourceRepairDTO;
	    PODate?: string;
	    RequestedDeliveryDate?: string;
	    UUID: string;
	    Kind: string;
	    State: string;
	    Reason: string;
	    SourceMissing: boolean;
	    QuoteNumber: string;
	    CustomerName: string;
	    Currency: string;
	    BillingAddress: string;
	    DeliveryAddress: string;
	    ShipToCode: string;
	    ContactEmail: string;
	    ContactPhone: string;
	    PONumber: string;
	    PaymentTerms: string;
	    Incoterms: string;
	    TaxZone: string;
	    TaxCategory: string;
	    AdjustmentReason: string;
	    ActorName: string;
	    ReceivedDate: string;
	    CreatedAt: string;
	    Items: PurchaseOrderCorrectionItemDTO[];
	    Groups: PurchaseOrderCorrectionGroupDTO[];
	    ID: number;
	    QuotationID: number;
	    SourceRevision: number;
	    CustomerID: number;
	    PreviousVersion: number;
	    ResultingVersion: number;
	    ActorID: number;
	    DiscountPercent: number;
	    SubtotalMinor: number;
	    DiscountMinor: number;
	    PpnBps: number;
	    PpnMinor: number;
	    AdjustmentMinor: number;
	    GrandTotalMinor: number;
	    BusinessCategory: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderCorrectionDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Attachment = this.convertValues(source["Attachment"], PurchaseOrderCorrectionAttachmentDTO);
	        this.Repair = this.convertValues(source["Repair"], PurchaseOrderSourceRepairDTO);
	        this.PODate = source["PODate"];
	        this.RequestedDeliveryDate = source["RequestedDeliveryDate"];
	        this.UUID = source["UUID"];
	        this.Kind = source["Kind"];
	        this.State = source["State"];
	        this.Reason = source["Reason"];
	        this.SourceMissing = source["SourceMissing"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.CustomerName = source["CustomerName"];
	        this.Currency = source["Currency"];
	        this.BillingAddress = source["BillingAddress"];
	        this.DeliveryAddress = source["DeliveryAddress"];
	        this.ShipToCode = source["ShipToCode"];
	        this.ContactEmail = source["ContactEmail"];
	        this.ContactPhone = source["ContactPhone"];
	        this.PONumber = source["PONumber"];
	        this.PaymentTerms = source["PaymentTerms"];
	        this.Incoterms = source["Incoterms"];
	        this.TaxZone = source["TaxZone"];
	        this.TaxCategory = source["TaxCategory"];
	        this.AdjustmentReason = source["AdjustmentReason"];
	        this.ActorName = source["ActorName"];
	        this.ReceivedDate = source["ReceivedDate"];
	        this.CreatedAt = source["CreatedAt"];
	        this.Items = this.convertValues(source["Items"], PurchaseOrderCorrectionItemDTO);
	        this.Groups = this.convertValues(source["Groups"], PurchaseOrderCorrectionGroupDTO);
	        this.ID = source["ID"];
	        this.QuotationID = source["QuotationID"];
	        this.SourceRevision = source["SourceRevision"];
	        this.CustomerID = source["CustomerID"];
	        this.PreviousVersion = source["PreviousVersion"];
	        this.ResultingVersion = source["ResultingVersion"];
	        this.ActorID = source["ActorID"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.SubtotalMinor = source["SubtotalMinor"];
	        this.DiscountMinor = source["DiscountMinor"];
	        this.PpnBps = source["PpnBps"];
	        this.PpnMinor = source["PpnMinor"];
	        this.AdjustmentMinor = source["AdjustmentMinor"];
	        this.GrandTotalMinor = source["GrandTotalMinor"];
	        this.BusinessCategory = source["BusinessCategory"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class PurchaseOrderItemInput {
	    QuotationItemNo?: number;
	    QuotationSubNo?: number;
	    LineKind: string;
	    ID?: number;
	    ClientKey?: string;
	    Description: string;
	    QuantityScaled: number;
	    UoM: string;
	    UnitPriceMinor: number;
	    DiscountEnabled: boolean;
	    DiscountPercent: number;
	    GroupKey: string;
	    ParentDescription: string;
	    DescriptionLines: string[];
	    AggregateGroupIndex: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderItemInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationItemNo = source["QuotationItemNo"];
	        this.QuotationSubNo = source["QuotationSubNo"];
	        this.LineKind = source["LineKind"];
	        this.ID = source["ID"];
	        this.ClientKey = source["ClientKey"];
	        this.Description = source["Description"];
	        this.QuantityScaled = source["QuantityScaled"];
	        this.UoM = source["UoM"];
	        this.UnitPriceMinor = source["UnitPriceMinor"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.GroupKey = source["GroupKey"];
	        this.ParentDescription = source["ParentDescription"];
	        this.DescriptionLines = source["DescriptionLines"];
	        this.AggregateGroupIndex = source["AggregateGroupIndex"];
	    }
	}
	export class PurchaseOrderCorrectionInput {
	    ID: number;
	    BillingAddress: string;
	    DeliveryAddress: string;
	    ShipToCode: string;
	    ContactEmail: string;
	    ContactPhone: string;
	    PONumber: string;
	    PODate: string;
	    ReceivedDate: string;
	    RequestedDeliveryDate: string;
	    Incoterms: string;
	    PaymentTerms: string;
	    BusinessCategory: string;
	    AdjustmentReason: string;
	    Reason: string;
	    Items: PurchaseOrderItemInput[];
	    AggregateGroups: PurchaseOrderAggregateGroupInput[];
	    DiscountPercent: number;
	    AdjustmentMinor: number;
	    ExpectedVersion: number;
	    Overwrite: boolean;
	    AcceptPastValidity: boolean;
	    LateValidityNote: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderCorrectionInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.BillingAddress = source["BillingAddress"];
	        this.DeliveryAddress = source["DeliveryAddress"];
	        this.ShipToCode = source["ShipToCode"];
	        this.ContactEmail = source["ContactEmail"];
	        this.ContactPhone = source["ContactPhone"];
	        this.PONumber = source["PONumber"];
	        this.PODate = source["PODate"];
	        this.ReceivedDate = source["ReceivedDate"];
	        this.RequestedDeliveryDate = source["RequestedDeliveryDate"];
	        this.Incoterms = source["Incoterms"];
	        this.PaymentTerms = source["PaymentTerms"];
	        this.BusinessCategory = source["BusinessCategory"];
	        this.AdjustmentReason = source["AdjustmentReason"];
	        this.Reason = source["Reason"];
	        this.Items = this.convertValues(source["Items"], PurchaseOrderItemInput);
	        this.AggregateGroups = this.convertValues(source["AggregateGroups"], PurchaseOrderAggregateGroupInput);
	        this.DiscountPercent = source["DiscountPercent"];
	        this.AdjustmentMinor = source["AdjustmentMinor"];
	        this.ExpectedVersion = source["ExpectedVersion"];
	        this.Overwrite = source["Overwrite"];
	        this.AcceptPastValidity = source["AcceptPastValidity"];
	        this.LateValidityNote = source["LateValidityNote"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class PurchaseOrderCreateItemDTO {
	    QuotationItemNo: number;
	    QuotationSubNo?: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderCreateItemDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationItemNo = source["QuotationItemNo"];
	        this.QuotationSubNo = source["QuotationSubNo"];
	    }
	}
	export class PurchaseOrderCreateInput {
	    ReceivedDate: string;
	    Items: PurchaseOrderCreateItemDTO[];
	    QuotationID: number;
	    RevisionNumber: number;
	    BusinessCategory: string;
	    AcceptPastValidity: boolean;
	    LateValidityNote: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderCreateInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ReceivedDate = source["ReceivedDate"];
	        this.Items = this.convertValues(source["Items"], PurchaseOrderCreateItemDTO);
	        this.QuotationID = source["QuotationID"];
	        this.RevisionNumber = source["RevisionNumber"];
	        this.BusinessCategory = source["BusinessCategory"];
	        this.AcceptPastValidity = source["AcceptPastValidity"];
	        this.LateValidityNote = source["LateValidityNote"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class PurchaseOrderItemDTO {
	    QuotationItemNo?: number;
	    QuotationSubNo?: number;
	    LineKind: string;
	    ID: number;
	    ClientKey?: string;
	    LineNumber: number;
	    Description: string;
	    QuantityScaled: number;
	    UoM: string;
	    UnitPriceMinor: number;
	    DiscountEnabled: boolean;
	    DiscountPercent: number;
	    GrossMinor: number;
	    DiscountMinor: number;
	    NetMinor: number;
	    GroupKey: string;
	    ParentDescription: string;
	    DescriptionLines: string[];
	    QuotedUnitPriceMinor?: number;
	    RemainingQuantityScaled?: number;
	    AggregateGroupID: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderItemDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationItemNo = source["QuotationItemNo"];
	        this.QuotationSubNo = source["QuotationSubNo"];
	        this.LineKind = source["LineKind"];
	        this.ID = source["ID"];
	        this.ClientKey = source["ClientKey"];
	        this.LineNumber = source["LineNumber"];
	        this.Description = source["Description"];
	        this.QuantityScaled = source["QuantityScaled"];
	        this.UoM = source["UoM"];
	        this.UnitPriceMinor = source["UnitPriceMinor"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.GrossMinor = source["GrossMinor"];
	        this.DiscountMinor = source["DiscountMinor"];
	        this.NetMinor = source["NetMinor"];
	        this.GroupKey = source["GroupKey"];
	        this.ParentDescription = source["ParentDescription"];
	        this.DescriptionLines = source["DescriptionLines"];
	        this.QuotedUnitPriceMinor = source["QuotedUnitPriceMinor"];
	        this.RemainingQuantityScaled = source["RemainingQuantityScaled"];
	        this.AggregateGroupID = source["AggregateGroupID"];
	    }
	}
	export class PurchaseOrderDTO {
	    PODate?: string;
	    RequestedDeliveryDate?: string;
	    UUID: string;
	    State: string;
	    QuoteNumber: string;
	    CustomerName: string;
	    BillingAddress: string;
	    DeliveryAddress: string;
	    ShipToCode: string;
	    ContactEmail: string;
	    ContactPhone: string;
	    PONumber: string;
	    ReceivedDate: string;
	    Incoterms: string;
	    Currency: string;
	    TaxZone: string;
	    TaxType: string;
	    ServiceCategory: string;
	    TaxCategory: string;
	    AdjustmentReason: string;
	    CreatedAt: string;
	    UpdatedAt: string;
	    Items: PurchaseOrderItemDTO[];
	    AggregateGroups: PurchaseOrderAggregateGroupDTO[];
	    ID: number;
	    QuotationID: number;
	    SourceRevision: number;
	    CustomerID: number;
	    PaymentTerms: string;
	    DiscountPercent: number;
	    PpnBps: number;
	    SubtotalMinor: number;
	    DiscountMinor: number;
	    PpnMinor: number;
	    AdjustmentMinor: number;
	    GrandTotalMinor: number;
	    PrintedSubtotalMinor: number;
	    PrintedDiscountMinor: number;
	    PrintedPpnMinor: number;
	    PrintedGrandTotalMinor: number;
	    SavedAt?: string;
	    SavedBy?: number;
	    PdfAbsentConfirmed: boolean;
	    SourceMissing: boolean;
	    SourceState: string;
	    PrintedTotalsKnown: boolean;
	    ConfirmationNumber?: string;
	    ConfirmationAssignedAt?: string;
	    ConfirmationWarn: boolean;
	    ConfirmationRequested: boolean;
	    Version: number;
	    LateValidityAcceptedAt?: string;
	    LateValidityAcceptedBy?: number;
	    LateValidityDaysPast?: number;
	    LateValidityNote?: string;
	    LateValidityReceivedDate?: string;
	    LateValidityValidUntil?: string;
	    BusinessCategory: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.PODate = source["PODate"];
	        this.RequestedDeliveryDate = source["RequestedDeliveryDate"];
	        this.UUID = source["UUID"];
	        this.State = source["State"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.CustomerName = source["CustomerName"];
	        this.BillingAddress = source["BillingAddress"];
	        this.DeliveryAddress = source["DeliveryAddress"];
	        this.ShipToCode = source["ShipToCode"];
	        this.ContactEmail = source["ContactEmail"];
	        this.ContactPhone = source["ContactPhone"];
	        this.PONumber = source["PONumber"];
	        this.ReceivedDate = source["ReceivedDate"];
	        this.Incoterms = source["Incoterms"];
	        this.Currency = source["Currency"];
	        this.TaxZone = source["TaxZone"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.TaxCategory = source["TaxCategory"];
	        this.AdjustmentReason = source["AdjustmentReason"];
	        this.CreatedAt = source["CreatedAt"];
	        this.UpdatedAt = source["UpdatedAt"];
	        this.Items = this.convertValues(source["Items"], PurchaseOrderItemDTO);
	        this.AggregateGroups = this.convertValues(source["AggregateGroups"], PurchaseOrderAggregateGroupDTO);
	        this.ID = source["ID"];
	        this.QuotationID = source["QuotationID"];
	        this.SourceRevision = source["SourceRevision"];
	        this.CustomerID = source["CustomerID"];
	        this.PaymentTerms = source["PaymentTerms"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.PpnBps = source["PpnBps"];
	        this.SubtotalMinor = source["SubtotalMinor"];
	        this.DiscountMinor = source["DiscountMinor"];
	        this.PpnMinor = source["PpnMinor"];
	        this.AdjustmentMinor = source["AdjustmentMinor"];
	        this.GrandTotalMinor = source["GrandTotalMinor"];
	        this.PrintedSubtotalMinor = source["PrintedSubtotalMinor"];
	        this.PrintedDiscountMinor = source["PrintedDiscountMinor"];
	        this.PrintedPpnMinor = source["PrintedPpnMinor"];
	        this.PrintedGrandTotalMinor = source["PrintedGrandTotalMinor"];
	        this.SavedAt = source["SavedAt"];
	        this.SavedBy = source["SavedBy"];
	        this.PdfAbsentConfirmed = source["PdfAbsentConfirmed"];
	        this.SourceMissing = source["SourceMissing"];
	        this.SourceState = source["SourceState"];
	        this.PrintedTotalsKnown = source["PrintedTotalsKnown"];
	        this.ConfirmationNumber = source["ConfirmationNumber"];
	        this.ConfirmationAssignedAt = source["ConfirmationAssignedAt"];
	        this.ConfirmationWarn = source["ConfirmationWarn"];
	        this.ConfirmationRequested = source["ConfirmationRequested"];
	        this.Version = source["Version"];
	        this.LateValidityAcceptedAt = source["LateValidityAcceptedAt"];
	        this.LateValidityAcceptedBy = source["LateValidityAcceptedBy"];
	        this.LateValidityDaysPast = source["LateValidityDaysPast"];
	        this.LateValidityNote = source["LateValidityNote"];
	        this.LateValidityReceivedDate = source["LateValidityReceivedDate"];
	        this.LateValidityValidUntil = source["LateValidityValidUntil"];
	        this.BusinessCategory = source["BusinessCategory"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderDecisionInput {
	    Key: string;
	    Choice: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDecisionInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Key = source["Key"];
	        this.Choice = source["Choice"];
	    }
	}
	export class PurchaseOrderDocumentContentDTO {
	    DataBase64: string;
	    ContentType: string;
	    Filename: string;
	    SHA256: string;
	    Version: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDocumentContentDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.DataBase64 = source["DataBase64"];
	        this.ContentType = source["ContentType"];
	        this.Filename = source["Filename"];
	        this.SHA256 = source["SHA256"];
	        this.Version = source["Version"];
	    }
	}
	export class PurchaseOrderDocumentDTO {
	    UUID: string;
	    SHA256: string;
	    ContentType: string;
	    OriginalFilename: string;
	    UploadedAt: string;
	    ReplacedAt?: string;
	    RemovedAt?: string;
	    RemovedBy?: number;
	    ID: number;
	    PurchaseOrderID: number;
	    Version: number;
	    SizeBytes: number;
	    UploadedBy: number;
	    Active: boolean;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDocumentDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.UUID = source["UUID"];
	        this.SHA256 = source["SHA256"];
	        this.ContentType = source["ContentType"];
	        this.OriginalFilename = source["OriginalFilename"];
	        this.UploadedAt = source["UploadedAt"];
	        this.ReplacedAt = source["ReplacedAt"];
	        this.RemovedAt = source["RemovedAt"];
	        this.RemovedBy = source["RemovedBy"];
	        this.ID = source["ID"];
	        this.PurchaseOrderID = source["PurchaseOrderID"];
	        this.Version = source["Version"];
	        this.SizeBytes = source["SizeBytes"];
	        this.UploadedBy = source["UploadedBy"];
	        this.Active = source["Active"];
	    }
	}
	export class PurchaseOrderDocumentStateDTO {
	    Document?: PurchaseOrderDocumentDTO;
	    Versions: PurchaseOrderDocumentDTO[];

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDocumentStateDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Document = this.convertValues(source["Document"], PurchaseOrderDocumentDTO);
	        this.Versions = this.convertValues(source["Versions"], PurchaseOrderDocumentDTO);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderDocumentUploadInput {
	    PurchaseOrderID: number;
	    DataBase64: string;
	    Filename: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDocumentUploadInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.PurchaseOrderID = source["PurchaseOrderID"];
	        this.DataBase64 = source["DataBase64"];
	        this.Filename = source["Filename"];
	    }
	}
	export class PurchaseOrderDraftLinkInput {
	    ID: number;
	    ExpectedVersion: number;
	    TargetQuotationID: number;
	    TargetRevisionNumber: number;
	    Decisions: PurchaseOrderDecisionInput[];
	    AcknowledgedMissing: string[];
	    AcknowledgedExtra: number[];
	    TaxChoice: string;
	    AcceptPastValidity: boolean;
	    LateValidityNote: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDraftLinkInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.ExpectedVersion = source["ExpectedVersion"];
	        this.TargetQuotationID = source["TargetQuotationID"];
	        this.TargetRevisionNumber = source["TargetRevisionNumber"];
	        this.Decisions = this.convertValues(source["Decisions"], PurchaseOrderDecisionInput);
	        this.AcknowledgedMissing = source["AcknowledgedMissing"];
	        this.AcknowledgedExtra = source["AcknowledgedExtra"];
	        this.TaxChoice = source["TaxChoice"];
	        this.AcceptPastValidity = source["AcceptPastValidity"];
	        this.LateValidityNote = source["LateValidityNote"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderDraftTaxBasisDTO {
	    TaxZone: string;
	    TaxType: string;
	    ServiceCategory: string;
	    TaxCategory: string;
	    PpnBps: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDraftTaxBasisDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.TaxZone = source["TaxZone"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.TaxCategory = source["TaxCategory"];
	        this.PpnBps = source["PpnBps"];
	    }
	}
	export class PurchaseOrderSourceLineDTO {
	    QuotationItemNo: number;
	    QuotationSubNo?: number;
	    LineLabel: string;
	    Description: string;
	    UoM: string;
	    QuantityScaled: number;
	    UnitPriceMinor: number;
	    DiscountEnabled: boolean;
	    DiscountPercent: number;
	    ParentDescription: string;
	    DescriptionLines: string[];
	    QuotedUnitPriceMinor: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderSourceLineDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationItemNo = source["QuotationItemNo"];
	        this.QuotationSubNo = source["QuotationSubNo"];
	        this.LineLabel = source["LineLabel"];
	        this.Description = source["Description"];
	        this.UoM = source["UoM"];
	        this.QuantityScaled = source["QuantityScaled"];
	        this.UnitPriceMinor = source["UnitPriceMinor"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.ParentDescription = source["ParentDescription"];
	        this.DescriptionLines = source["DescriptionLines"];
	        this.QuotedUnitPriceMinor = source["QuotedUnitPriceMinor"];
	    }
	}
	export class PurchaseOrderSourceDTO {
	    QuotationID: number;
	    RevisionNumber: number;
	    QuoteNumber: string;
	    CustomerID: number;
	    CustomerName: string;
	    Currency: string;
	    PaymentTerms: string;
	    Incoterms: string;
	    TaxZone: string;
	    TaxType: string;
	    ServiceCategory: string;
	    DiscountPercent: number;
	    Lines: PurchaseOrderSourceLineDTO[];
	    PrintedSubtotalMinor: number;
	    PrintedDiscountMinor: number;
	    PrintedPpnMinor: number;
	    PrintedGrandTotalMinor: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderSourceDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.QuotationID = source["QuotationID"];
	        this.RevisionNumber = source["RevisionNumber"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.CustomerID = source["CustomerID"];
	        this.CustomerName = source["CustomerName"];
	        this.Currency = source["Currency"];
	        this.PaymentTerms = source["PaymentTerms"];
	        this.Incoterms = source["Incoterms"];
	        this.TaxZone = source["TaxZone"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.Lines = this.convertValues(source["Lines"], PurchaseOrderSourceLineDTO);
	        this.PrintedSubtotalMinor = source["PrintedSubtotalMinor"];
	        this.PrintedDiscountMinor = source["PrintedDiscountMinor"];
	        this.PrintedPpnMinor = source["PrintedPpnMinor"];
	        this.PrintedGrandTotalMinor = source["PrintedGrandTotalMinor"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderDraftLinkReviewDTO {
	    Order: PurchaseOrderDTO;
	    Source: PurchaseOrderSourceDTO;
	    DocumentState: string;
	    DraftTax: PurchaseOrderDraftTaxBasisDTO;
	    SourceTax: PurchaseOrderDraftTaxBasisDTO;
	    TaxChoiceRequired: boolean;
	    PastValidity: boolean;
	    ValidUntil?: string;
	    DaysPastValidity: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderDraftLinkReviewDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Order = this.convertValues(source["Order"], PurchaseOrderDTO);
	        this.Source = this.convertValues(source["Source"], PurchaseOrderSourceDTO);
	        this.DocumentState = source["DocumentState"];
	        this.DraftTax = this.convertValues(source["DraftTax"], PurchaseOrderDraftTaxBasisDTO);
	        this.SourceTax = this.convertValues(source["SourceTax"], PurchaseOrderDraftTaxBasisDTO);
	        this.TaxChoiceRequired = source["TaxChoiceRequired"];
	        this.PastValidity = source["PastValidity"];
	        this.ValidUntil = source["ValidUntil"];
	        this.DaysPastValidity = source["DaysPastValidity"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class PurchaseOrderExpiredDTO {
	    ValidUntil: string;
	    DaysPastValidity: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderExpiredDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ValidUntil = source["ValidUntil"];
	        this.DaysPastValidity = source["DaysPastValidity"];
	    }
	}
	export class PurchaseOrderFinalizeInput {
	    ID: number;
	    BillingAddress: string;
	    DeliveryAddress: string;
	    ShipToCode: string;
	    ContactEmail: string;
	    ContactPhone: string;
	    PONumber: string;
	    PODate: string;
	    ReceivedDate: string;
	    RequestedDeliveryDate: string;
	    Incoterms: string;
	    PaymentTerms: string;
	    BusinessCategory: string;
	    AdjustmentReason: string;
	    Items: PurchaseOrderItemInput[];
	    AggregateGroups: PurchaseOrderAggregateGroupInput[];
	    Decisions: PurchaseOrderDecisionInput[];
	    AcknowledgedMissing: string[];
	    AcknowledgedExtra: number[];
	    DiscountPercent: number;
	    AdjustmentMinor: number;
	    ExpectedVersion: number;
	    Overwrite: boolean;
	    DocumentConfirmed: boolean;
	    AssignConfirmationNumber: boolean;
	    AcceptPastValidity: boolean;
	    LateValidityNote: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderFinalizeInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.BillingAddress = source["BillingAddress"];
	        this.DeliveryAddress = source["DeliveryAddress"];
	        this.ShipToCode = source["ShipToCode"];
	        this.ContactEmail = source["ContactEmail"];
	        this.ContactPhone = source["ContactPhone"];
	        this.PONumber = source["PONumber"];
	        this.PODate = source["PODate"];
	        this.ReceivedDate = source["ReceivedDate"];
	        this.RequestedDeliveryDate = source["RequestedDeliveryDate"];
	        this.Incoterms = source["Incoterms"];
	        this.PaymentTerms = source["PaymentTerms"];
	        this.BusinessCategory = source["BusinessCategory"];
	        this.AdjustmentReason = source["AdjustmentReason"];
	        this.Items = this.convertValues(source["Items"], PurchaseOrderItemInput);
	        this.AggregateGroups = this.convertValues(source["AggregateGroups"], PurchaseOrderAggregateGroupInput);
	        this.Decisions = this.convertValues(source["Decisions"], PurchaseOrderDecisionInput);
	        this.AcknowledgedMissing = source["AcknowledgedMissing"];
	        this.AcknowledgedExtra = source["AcknowledgedExtra"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.AdjustmentMinor = source["AdjustmentMinor"];
	        this.ExpectedVersion = source["ExpectedVersion"];
	        this.Overwrite = source["Overwrite"];
	        this.DocumentConfirmed = source["DocumentConfirmed"];
	        this.AssignConfirmationNumber = source["AssignConfirmationNumber"];
	        this.AcceptPastValidity = source["AcceptPastValidity"];
	        this.LateValidityNote = source["LateValidityNote"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class PurchaseOrderListCustomerDTO {
	    Name: string;
	    ID: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderListCustomerDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Name = source["Name"];
	        this.ID = source["ID"];
	    }
	}
	export class PurchaseOrderListRowDTO {
	    UUID: string;
	    State: string;
	    PONumber: string;
	    QuoteNumber: string;
	    CustomerName: string;
	    ReceivedDate: string;
	    Currency: string;
	    ID: number;
	    CustomerID: number;
	    SourceRevision: number;
	    SourceMissing: boolean;
	    SourceState: string;
	    BusinessCategory: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderListRowDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.UUID = source["UUID"];
	        this.State = source["State"];
	        this.PONumber = source["PONumber"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.CustomerName = source["CustomerName"];
	        this.ReceivedDate = source["ReceivedDate"];
	        this.Currency = source["Currency"];
	        this.ID = source["ID"];
	        this.CustomerID = source["CustomerID"];
	        this.SourceRevision = source["SourceRevision"];
	        this.SourceMissing = source["SourceMissing"];
	        this.SourceState = source["SourceState"];
	        this.BusinessCategory = source["BusinessCategory"];
	    }
	}
	export class PurchaseOrderListPageDTO {
	    PurchaseOrders: PurchaseOrderListRowDTO[];
	    Customers: PurchaseOrderListCustomerDTO[];
	    Page: number;
	    PageSize: number;
	    Total: number;
	    TotalPages: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderListPageDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.PurchaseOrders = this.convertValues(source["PurchaseOrders"], PurchaseOrderListRowDTO);
	        this.Customers = this.convertValues(source["Customers"], PurchaseOrderListCustomerDTO);
	        this.Page = source["Page"];
	        this.PageSize = source["PageSize"];
	        this.Total = source["Total"];
	        this.TotalPages = source["TotalPages"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderListQuery {
	    Search: string;
	    State: string;
	    CustomerIDs: number[];
	    ReceivedFrom: string;
	    ReceivedTo: string;
	    SourceMissing: string;
	    Category: string;
	    Page: number;
	    PageSize: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderListQuery(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Search = source["Search"];
	        this.State = source["State"];
	        this.CustomerIDs = source["CustomerIDs"];
	        this.ReceivedFrom = source["ReceivedFrom"];
	        this.ReceivedTo = source["ReceivedTo"];
	        this.SourceMissing = source["SourceMissing"];
	        this.Category = source["Category"];
	        this.Page = source["Page"];
	        this.PageSize = source["PageSize"];
	    }
	}

	export class PurchaseOrderReviewDTO {
	    Order: PurchaseOrderDTO;
	    Source: PurchaseOrderSourceDTO;
	    DocumentState: string;
	    PastValidity: boolean;
	    ValidUntil?: string;
	    DaysPastValidity: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderReviewDTO(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Order = this.convertValues(source["Order"], PurchaseOrderDTO);
	        this.Source = this.convertValues(source["Source"], PurchaseOrderSourceDTO);
	        this.DocumentState = source["DocumentState"];
	        this.PastValidity = source["PastValidity"];
	        this.ValidUntil = source["ValidUntil"];
	        this.DaysPastValidity = source["DaysPastValidity"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}




	export class PurchaseOrderSourceRepairInput {
	    ID: number;
	    TargetQuotationID: number;
	    TargetRevisionNumber: number;
	    BillingAddress: string;
	    DeliveryAddress: string;
	    ShipToCode: string;
	    ContactEmail: string;
	    ContactPhone: string;
	    PONumber: string;
	    PODate: string;
	    ReceivedDate: string;
	    RequestedDeliveryDate: string;
	    Incoterms: string;
	    PaymentTerms: string;
	    BusinessCategory: string;
	    AdjustmentReason: string;
	    Reason: string;
	    Items: PurchaseOrderItemInput[];
	    AggregateGroups: PurchaseOrderAggregateGroupInput[];
	    Decisions: PurchaseOrderDecisionInput[];
	    AcknowledgedMissing: string[];
	    AcknowledgedExtra: number[];
	    DiscountPercent: number;
	    AdjustmentMinor: number;
	    ExpectedVersion: number;
	    AcceptPastValidity: boolean;
	    LateValidityNote: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderSourceRepairInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.TargetQuotationID = source["TargetQuotationID"];
	        this.TargetRevisionNumber = source["TargetRevisionNumber"];
	        this.BillingAddress = source["BillingAddress"];
	        this.DeliveryAddress = source["DeliveryAddress"];
	        this.ShipToCode = source["ShipToCode"];
	        this.ContactEmail = source["ContactEmail"];
	        this.ContactPhone = source["ContactPhone"];
	        this.PONumber = source["PONumber"];
	        this.PODate = source["PODate"];
	        this.ReceivedDate = source["ReceivedDate"];
	        this.RequestedDeliveryDate = source["RequestedDeliveryDate"];
	        this.Incoterms = source["Incoterms"];
	        this.PaymentTerms = source["PaymentTerms"];
	        this.BusinessCategory = source["BusinessCategory"];
	        this.AdjustmentReason = source["AdjustmentReason"];
	        this.Reason = source["Reason"];
	        this.Items = this.convertValues(source["Items"], PurchaseOrderItemInput);
	        this.AggregateGroups = this.convertValues(source["AggregateGroups"], PurchaseOrderAggregateGroupInput);
	        this.Decisions = this.convertValues(source["Decisions"], PurchaseOrderDecisionInput);
	        this.AcknowledgedMissing = source["AcknowledgedMissing"];
	        this.AcknowledgedExtra = source["AcknowledgedExtra"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.AdjustmentMinor = source["AdjustmentMinor"];
	        this.ExpectedVersion = source["ExpectedVersion"];
	        this.AcceptPastValidity = source["AcceptPastValidity"];
	        this.LateValidityNote = source["LateValidityNote"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderSourceReviewInput {
	    ID: number;
	    QuotationID: number;
	    RevisionNumber: number;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderSourceReviewInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.QuotationID = source["QuotationID"];
	        this.RevisionNumber = source["RevisionNumber"];
	    }
	}
	export class PurchaseOrderUpdateInput {
	    ID: number;
	    BillingAddress: string;
	    DeliveryAddress: string;
	    ShipToCode: string;
	    ContactEmail: string;
	    ContactPhone: string;
	    PONumber: string;
	    PODate: string;
	    ReceivedDate: string;
	    RequestedDeliveryDate: string;
	    Incoterms: string;
	    PaymentTerms: string;
	    AdjustmentReason: string;
	    ConfirmationRequested: boolean;
	    Items: PurchaseOrderItemInput[];
	    AggregateGroups: PurchaseOrderAggregateGroupInput[];
	    DiscountPercent: number;
	    AdjustmentMinor: number;
	    Currency: string;
	    TaxZone: string;
	    TaxType: string;
	    ServiceCategory: string;
	    BusinessCategory: string;
	    ExpectedVersion: number;
	    Overwrite: boolean;
	    AcceptPastValidity: boolean;
	    LateValidityNote: string;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderUpdateInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.BillingAddress = source["BillingAddress"];
	        this.DeliveryAddress = source["DeliveryAddress"];
	        this.ShipToCode = source["ShipToCode"];
	        this.ContactEmail = source["ContactEmail"];
	        this.ContactPhone = source["ContactPhone"];
	        this.PONumber = source["PONumber"];
	        this.PODate = source["PODate"];
	        this.ReceivedDate = source["ReceivedDate"];
	        this.RequestedDeliveryDate = source["RequestedDeliveryDate"];
	        this.Incoterms = source["Incoterms"];
	        this.PaymentTerms = source["PaymentTerms"];
	        this.AdjustmentReason = source["AdjustmentReason"];
	        this.ConfirmationRequested = source["ConfirmationRequested"];
	        this.Items = this.convertValues(source["Items"], PurchaseOrderItemInput);
	        this.AggregateGroups = this.convertValues(source["AggregateGroups"], PurchaseOrderAggregateGroupInput);
	        this.DiscountPercent = source["DiscountPercent"];
	        this.AdjustmentMinor = source["AdjustmentMinor"];
	        this.Currency = source["Currency"];
	        this.TaxZone = source["TaxZone"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.BusinessCategory = source["BusinessCategory"];
	        this.ExpectedVersion = source["ExpectedVersion"];
	        this.Overwrite = source["Overwrite"];
	        this.AcceptPastValidity = source["AcceptPastValidity"];
	        this.LateValidityNote = source["LateValidityNote"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PurchaseOrderWriteResult {
	    Order?: PurchaseOrderDTO;
	    Conflict?: PurchaseOrderConflictDTO;
	    Expired?: PurchaseOrderExpiredDTO;
	    SavedRecord: boolean;

	    static createFrom(source: any = {}) {
	        return new PurchaseOrderWriteResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Order = this.convertValues(source["Order"], PurchaseOrderDTO);
	        this.Conflict = this.convertValues(source["Conflict"], PurchaseOrderConflictDTO);
	        this.Expired = this.convertValues(source["Expired"], PurchaseOrderExpiredDTO);
	        this.SavedRecord = source["SavedRecord"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class QuotationSubSubItemInput {
	    Description: string;

	    static createFrom(source: any = {}) {
	        return new QuotationSubSubItemInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Description = source["Description"];
	    }
	}
	export class QuotationSubItemInput {
	    Description: string;
	    UoM: string;
	    UnitCost: number;
	    Qty: number;
	    MarginPercent: number;
	    DiscountPercent: number;
	    DiscountEnabled: boolean;
	    MarginEnabled: boolean;
	    No: number;
	    SubSubItems: QuotationSubSubItemInput[];

	    static createFrom(source: any = {}) {
	        return new QuotationSubItemInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Description = source["Description"];
	        this.UoM = source["UoM"];
	        this.UnitCost = source["UnitCost"];
	        this.Qty = source["Qty"];
	        this.MarginPercent = source["MarginPercent"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.No = source["No"];
	        this.SubSubItems = this.convertValues(source["SubSubItems"], QuotationSubSubItemInput);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class QuotationItemInput {
	    Description: string;
	    UoM: string;
	    SubItems: QuotationSubItemInput[];
	    UnitPrice: number;
	    Qty: number;
	    No: number;
	    MarginPercent: number;
	    DiscountPercent: number;
	    DiscountEnabled: boolean;
	    MarginEnabled: boolean;
	    ShowSubPrices: boolean;

	    static createFrom(source: any = {}) {
	        return new QuotationItemInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Description = source["Description"];
	        this.UoM = source["UoM"];
	        this.SubItems = this.convertValues(source["SubItems"], QuotationSubItemInput);
	        this.UnitPrice = source["UnitPrice"];
	        this.Qty = source["Qty"];
	        this.No = source["No"];
	        this.MarginPercent = source["MarginPercent"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.ShowSubPrices = source["ShowSubPrices"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class QuotationInput {
	    Incoterm: string;
	    Subject: string;
	    RecipientName: string;
	    Note: string;
	    TaxZone: string;
	    TaxCategory: string;
	    TaxType: string;
	    ServiceCategory: string;
	    Items: QuotationItemInput[];
	    DiscountPercent: number;
	    PaymentTerm: number;
	    LeadTimeYears: number;
	    LeadTimeMonths: number;
	    LeadTimeWeeks: number;
	    LeadTimeDays: number;
	    CustomerID: number;
	    Validity: number;

	    static createFrom(source: any = {}) {
	        return new QuotationInput(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Incoterm = source["Incoterm"];
	        this.Subject = source["Subject"];
	        this.RecipientName = source["RecipientName"];
	        this.Note = source["Note"];
	        this.TaxZone = source["TaxZone"];
	        this.TaxCategory = source["TaxCategory"];
	        this.TaxType = source["TaxType"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.Items = this.convertValues(source["Items"], QuotationItemInput);
	        this.DiscountPercent = source["DiscountPercent"];
	        this.PaymentTerm = source["PaymentTerm"];
	        this.LeadTimeYears = source["LeadTimeYears"];
	        this.LeadTimeMonths = source["LeadTimeMonths"];
	        this.LeadTimeWeeks = source["LeadTimeWeeks"];
	        this.LeadTimeDays = source["LeadTimeDays"];
	        this.CustomerID = source["CustomerID"];
	        this.Validity = source["Validity"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class QuotationListPage {
	    Quotations: ArchivedQuotationSummary[];
	    Page: number;
	    PageSize: number;
	    Total: number;
	    TotalPages: number;

	    static createFrom(source: any = {}) {
	        return new QuotationListPage(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Quotations = this.convertValues(source["Quotations"], ArchivedQuotationSummary);
	        this.Page = source["Page"];
	        this.PageSize = source["PageSize"];
	        this.Total = source["Total"];
	        this.TotalPages = source["TotalPages"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class SavedDraft {
	    Payload: string;
	    Subject: string;
	    CustomerName: string;
	    Label: string;
	    ID: number;
	    ItemCount: number;
	    CustomerID: number;

	    static createFrom(source: any = {}) {
	        return new SavedDraft(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Payload = source["Payload"];
	        this.Subject = source["Subject"];
	        this.CustomerName = source["CustomerName"];
	        this.Label = source["Label"];
	        this.ID = source["ID"];
	        this.ItemCount = source["ItemCount"];
	        this.CustomerID = source["CustomerID"];
	    }
	}
	export class SessionStatus {
	    State: string;
	    User: AuthUserDTO;
	    Code: string;
	    Message: string;
	    ExpiresAt: string;
	    CanRenew: boolean;

	    static createFrom(source: any = {}) {
	        return new SessionStatus(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.State = source["State"];
	        this.User = this.convertValues(source["User"], AuthUserDTO);
	        this.Code = source["Code"];
	        this.Message = source["Message"];
	        this.ExpiresAt = source["ExpiresAt"];
	        this.CanRenew = source["CanRenew"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UpdateInfo {
	    Current: string;
	    Latest: string;
	    NotesURL: string;
	    DownloadURL: string;
	    UpdateAvailable: boolean;
	    Required: boolean;

	    static createFrom(source: any = {}) {
	        return new UpdateInfo(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Current = source["Current"];
	        this.Latest = source["Latest"];
	        this.NotesURL = source["NotesURL"];
	        this.DownloadURL = source["DownloadURL"];
	        this.UpdateAvailable = source["UpdateAvailable"];
	        this.Required = source["Required"];
	    }
	}

}

export namespace currency {

	export class CurrencyInfo {
	    code: string;
	    exponent: number;
	    symbol: string;
	    position: string;
	    groupSep: string;
	    decimalSep: string;
	    symbolSpaced: boolean;

	    static createFrom(source: any = {}) {
	        return new CurrencyInfo(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.exponent = source["exponent"];
	        this.symbol = source["symbol"];
	        this.position = source["position"];
	        this.groupSep = source["groupSep"];
	        this.decimalSep = source["decimalSep"];
	        this.symbolSpaced = source["symbolSpaced"];
	    }
	}

}

export namespace poreport {

	export class Category {
	    businessCategory: string;
	    label: string;
	    poCount: number;
	    amountMinor: number;
	    costedMinor: number;
	    uncostedMinor: number;
	    extraExpenseMinor: number;
	    capitalMinor: number;
	    marginMinor: number;
	    marginBps?: number;
	    coverageBps?: number;

	    static createFrom(source: any = {}) {
	        return new Category(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.businessCategory = source["businessCategory"];
	        this.label = source["label"];
	        this.poCount = source["poCount"];
	        this.amountMinor = source["amountMinor"];
	        this.costedMinor = source["costedMinor"];
	        this.uncostedMinor = source["uncostedMinor"];
	        this.extraExpenseMinor = source["extraExpenseMinor"];
	        this.capitalMinor = source["capitalMinor"];
	        this.marginMinor = source["marginMinor"];
	        this.marginBps = source["marginBps"];
	        this.coverageBps = source["coverageBps"];
	    }
	}
	export class CategorySeries {
	    businessCategory: string;
	    marginBps: number[];

	    static createFrom(source: any = {}) {
	        return new CategorySeries(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.businessCategory = source["businessCategory"];
	        this.marginBps = source["marginBps"];
	    }
	}
	export class Company {
	    name: string;
	    address: string;

	    static createFrom(source: any = {}) {
	        return new Company(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.address = source["address"];
	    }
	}
	export class CurrentProjectionRemainder {
	    low: number;
	    base: number;
	    high: number;
	    capital: number;
	    margin: number;
	    marginBps?: number;
	    sampleSize: number;
	    source: string;

	    static createFrom(source: any = {}) {
	        return new CurrentProjectionRemainder(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.low = source["low"];
	        this.base = source["base"];
	        this.high = source["high"];
	        this.capital = source["capital"];
	        this.margin = source["margin"];
	        this.marginBps = source["marginBps"];
	        this.sampleSize = source["sampleSize"];
	        this.source = source["source"];
	    }
	}
	export class Metrics {
	    poCount: number;
	    amountMinor: number;
	    costedMinor: number;
	    uncostedMinor: number;
	    extraExpenseMinor: number;
	    capitalMinor: number;
	    marginMinor: number;
	    marginBps?: number;
	    coverageBps?: number;

	    static createFrom(source: any = {}) {
	        return new Metrics(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.poCount = source["poCount"];
	        this.amountMinor = source["amountMinor"];
	        this.costedMinor = source["costedMinor"];
	        this.uncostedMinor = source["uncostedMinor"];
	        this.extraExpenseMinor = source["extraExpenseMinor"];
	        this.capitalMinor = source["capitalMinor"];
	        this.marginMinor = source["marginMinor"];
	        this.marginBps = source["marginBps"];
	        this.coverageBps = source["coverageBps"];
	    }
	}
	export class CurrentMonthProjection {
	    actual: Metrics;
	    remainder: CurrentProjectionRemainder;

	    static createFrom(source: any = {}) {
	        return new CurrentMonthProjection(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.actual = this.convertValues(source["actual"], Metrics);
	        this.remainder = this.convertValues(source["remainder"], CurrentProjectionRemainder);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ProjectedBucket {
	    periodStart: string;
	    amountLowMinor: number;
	    amountBaseMinor: number;
	    amountHighMinor: number;
	    capitalMinor: number;
	    marginMinor: number;
	    marginBps?: number;
	    sampleSize: number;
	    source: string;

	    static createFrom(source: any = {}) {
	        return new ProjectedBucket(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.periodStart = source["periodStart"];
	        this.amountLowMinor = source["amountLowMinor"];
	        this.amountBaseMinor = source["amountBaseMinor"];
	        this.amountHighMinor = source["amountHighMinor"];
	        this.capitalMinor = source["capitalMinor"];
	        this.marginMinor = source["marginMinor"];
	        this.marginBps = source["marginBps"];
	        this.sampleSize = source["sampleSize"];
	        this.source = source["source"];
	    }
	}
	export class CurrentProjectionBasis {
	    from: string;
	    to: string;
	    units: number;
	    poCount: number;
	    asOf: string;

	    static createFrom(source: any = {}) {
	        return new CurrentProjectionBasis(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.from = source["from"];
	        this.to = source["to"];
	        this.units = source["units"];
	        this.poCount = source["poCount"];
	        this.asOf = source["asOf"];
	    }
	}
	export class CurrentProjection {
	    mode: string;
	    status: string;
	    reason?: string;
	    method: string;
	    basis: CurrentProjectionBasis;
	    buckets: ProjectedBucket[];
	    currentMonth?: CurrentMonthProjection;

	    static createFrom(source: any = {}) {
	        return new CurrentProjection(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.status = source["status"];
	        this.reason = source["reason"];
	        this.method = source["method"];
	        this.basis = this.convertValues(source["basis"], CurrentProjectionBasis);
	        this.buckets = this.convertValues(source["buckets"], ProjectedBucket);
	        this.currentMonth = this.convertValues(source["currentMonth"], CurrentMonthProjection);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class FulfillmentContribution {
	    id: number;
	    poNumber: string;
	    state: string;
	    receivedDate: string;
	    allocatedQuantityScaled: number;

	    static createFrom(source: any = {}) {
	        return new FulfillmentContribution(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.poNumber = source["poNumber"];
	        this.state = source["state"];
	        this.receivedDate = source["receivedDate"];
	        this.allocatedQuantityScaled = source["allocatedQuantityScaled"];
	    }
	}
	export class FulfillmentExtraExpense {
	    purchaseOrderId: number;
	    poNumber: string;
	    lineNumber: number;
	    description: string;
	    quantityScaled: number;
	    uom: string;
	    amountMinor: number;
	    groupTitle?: string;

	    static createFrom(source: any = {}) {
	        return new FulfillmentExtraExpense(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.purchaseOrderId = source["purchaseOrderId"];
	        this.poNumber = source["poNumber"];
	        this.lineNumber = source["lineNumber"];
	        this.description = source["description"];
	        this.quantityScaled = source["quantityScaled"];
	        this.uom = source["uom"];
	        this.amountMinor = source["amountMinor"];
	        this.groupTitle = source["groupTitle"];
	    }
	}
	export class FulfillmentItem {
	    quotationItemNo: number;
	    quotationSubNo?: number;
	    label: string;
	    description: string;
	    groupTitle?: string;
	    removed?: boolean;
	    quotedQuantityScaled: number;
	    boughtQuantityScaled: number;
	    unsoldQuantityScaled: number;
	    expiredUnboughtQuantityScaled: number;
	    overBoughtQuantityScaled: number;
	    realizedAmountMinor: number;
	    realizedMarginMinor: number;
	    unsoldAmountMinor: number;
	    unsoldMarginMinor: number;
	    expiredUnboughtAmountMinor: number;
	    expiredUnboughtMarginMinor: number;
	    quantityExtraIncomeAmountMinor: number;
	    quantityExtraIncomeMarginMinor: number;
	    priceExtraIncomeMinor: number;
	    priceLossMinor: number;
	    closedLossAmountMinor: number;
	    closedLossMarginMinor: number;
	    purchaseOrders: FulfillmentContribution[];

	    static createFrom(source: any = {}) {
	        return new FulfillmentItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.quotationItemNo = source["quotationItemNo"];
	        this.quotationSubNo = source["quotationSubNo"];
	        this.label = source["label"];
	        this.description = source["description"];
	        this.groupTitle = source["groupTitle"];
	        this.removed = source["removed"];
	        this.quotedQuantityScaled = source["quotedQuantityScaled"];
	        this.boughtQuantityScaled = source["boughtQuantityScaled"];
	        this.unsoldQuantityScaled = source["unsoldQuantityScaled"];
	        this.expiredUnboughtQuantityScaled = source["expiredUnboughtQuantityScaled"];
	        this.overBoughtQuantityScaled = source["overBoughtQuantityScaled"];
	        this.realizedAmountMinor = source["realizedAmountMinor"];
	        this.realizedMarginMinor = source["realizedMarginMinor"];
	        this.unsoldAmountMinor = source["unsoldAmountMinor"];
	        this.unsoldMarginMinor = source["unsoldMarginMinor"];
	        this.expiredUnboughtAmountMinor = source["expiredUnboughtAmountMinor"];
	        this.expiredUnboughtMarginMinor = source["expiredUnboughtMarginMinor"];
	        this.quantityExtraIncomeAmountMinor = source["quantityExtraIncomeAmountMinor"];
	        this.quantityExtraIncomeMarginMinor = source["quantityExtraIncomeMarginMinor"];
	        this.priceExtraIncomeMinor = source["priceExtraIncomeMinor"];
	        this.priceLossMinor = source["priceLossMinor"];
	        this.closedLossAmountMinor = source["closedLossAmountMinor"];
	        this.closedLossMarginMinor = source["closedLossMarginMinor"];
	        this.purchaseOrders = this.convertValues(source["purchaseOrders"], FulfillmentContribution);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class FulfillmentQuotation {
	    quotationId: number;
	    quoteNumber: string;
	    customerName: string;
	    subject: string;
	    currency: string;
	    latestRevision: number;
	    issuedAt: string;
	    validUntil: string;
	    status: string;
	    items: FulfillmentItem[];
	    extraExpenses: FulfillmentExtraExpense[];

	    static createFrom(source: any = {}) {
	        return new FulfillmentQuotation(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.quotationId = source["quotationId"];
	        this.quoteNumber = source["quoteNumber"];
	        this.customerName = source["customerName"];
	        this.subject = source["subject"];
	        this.currency = source["currency"];
	        this.latestRevision = source["latestRevision"];
	        this.issuedAt = source["issuedAt"];
	        this.validUntil = source["validUntil"];
	        this.status = source["status"];
	        this.items = this.convertValues(source["items"], FulfillmentItem);
	        this.extraExpenses = this.convertValues(source["extraExpenses"], FulfillmentExtraExpense);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class FulfillmentQuery {
	    currency: string;
	    status: string;
	    search: string;
	    page: number;
	    pageSize: number;

	    static createFrom(source: any = {}) {
	        return new FulfillmentQuery(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.currency = source["currency"];
	        this.status = source["status"];
	        this.search = source["search"];
	        this.page = source["page"];
	        this.pageSize = source["pageSize"];
	    }
	}
	export class FulfillmentPage {
	    asOf: string;
	    filter: FulfillmentQuery;
	    quotations: FulfillmentQuotation[];
	    page: number;
	    pageSize: number;
	    total: number;
	    totalPages: number;

	    static createFrom(source: any = {}) {
	        return new FulfillmentPage(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.asOf = source["asOf"];
	        this.filter = this.convertValues(source["filter"], FulfillmentQuery);
	        this.quotations = this.convertValues(source["quotations"], FulfillmentQuotation);
	        this.page = source["page"];
	        this.pageSize = source["pageSize"];
	        this.total = source["total"];
	        this.totalPages = source["totalPages"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}



	export class MonthSummaryProjection {
	    status: string;
	    reason?: string;
	    method: string;
	    remainder?: CurrentProjectionRemainder;

	    static createFrom(source: any = {}) {
	        return new MonthSummaryProjection(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = source["status"];
	        this.reason = source["reason"];
	        this.method = source["method"];
	        this.remainder = this.convertValues(source["remainder"], CurrentProjectionRemainder);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MonthSummary {
	    month: string;
	    from: string;
	    to: string;
	    asOf: string;
	    mode: string;
	    actual: Metrics;
	    recordedFuture?: Metrics;
	    projection: MonthSummaryProjection;

	    static createFrom(source: any = {}) {
	        return new MonthSummary(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.month = source["month"];
	        this.from = source["from"];
	        this.to = source["to"];
	        this.asOf = source["asOf"];
	        this.mode = source["mode"];
	        this.actual = this.convertValues(source["actual"], Metrics);
	        this.recordedFuture = this.convertValues(source["recordedFuture"], Metrics);
	        this.projection = this.convertValues(source["projection"], MonthSummaryProjection);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class Note {
	    code: string;
	    text: string;

	    static createFrom(source: any = {}) {
	        return new Note(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.text = source["text"];
	    }
	}
	export class Period {
	    periodStart: string;
	    partial: boolean;
	    inProgress: boolean;
	    poCount: number;
	    amountMinor: number;
	    costedMinor: number;
	    uncostedMinor: number;
	    extraExpenseMinor: number;
	    capitalMinor: number;
	    marginMinor: number;
	    marginBps?: number;
	    coverageBps?: number;

	    static createFrom(source: any = {}) {
	        return new Period(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.periodStart = source["periodStart"];
	        this.partial = source["partial"];
	        this.inProgress = source["inProgress"];
	        this.poCount = source["poCount"];
	        this.amountMinor = source["amountMinor"];
	        this.costedMinor = source["costedMinor"];
	        this.uncostedMinor = source["uncostedMinor"];
	        this.extraExpenseMinor = source["extraExpenseMinor"];
	        this.capitalMinor = source["capitalMinor"];
	        this.marginMinor = source["marginMinor"];
	        this.marginBps = source["marginBps"];
	        this.coverageBps = source["coverageBps"];
	    }
	}
	export class PipelineSummary {
	    unsoldAmountMinor: number;
	    unsoldMarginMinor: number;
	    expiredUnboughtAmountMinor: number;
	    expiredUnboughtMarginMinor: number;
	    fulfillmentBps: number;

	    static createFrom(source: any = {}) {
	        return new PipelineSummary(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.unsoldAmountMinor = source["unsoldAmountMinor"];
	        this.unsoldMarginMinor = source["unsoldMarginMinor"];
	        this.expiredUnboughtAmountMinor = source["expiredUnboughtAmountMinor"];
	        this.expiredUnboughtMarginMinor = source["expiredUnboughtMarginMinor"];
	        this.fulfillmentBps = source["fulfillmentBps"];
	    }
	}
	export class Population {
	    availableCurrencies: string[];
	    hasUnassigned: boolean;
	    sourceMissingPoCount: number;
	    unallocatedPoCount: number;
	    legacyFallbackPoCount: number;
	    expiredUnclosedQuotationCount: number;

	    static createFrom(source: any = {}) {
	        return new Population(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.availableCurrencies = source["availableCurrencies"];
	        this.hasUnassigned = source["hasUnassigned"];
	        this.sourceMissingPoCount = source["sourceMissingPoCount"];
	        this.unallocatedPoCount = source["unallocatedPoCount"];
	        this.legacyFallbackPoCount = source["legacyFallbackPoCount"];
	        this.expiredUnclosedQuotationCount = source["expiredUnclosedQuotationCount"];
	    }
	}

	export class ProjectionBasis {
	    historyFrom: string;
	    historyTo: string;
	    completeMonths: number;
	    poCount: number;
	    asOf: string;

	    static createFrom(source: any = {}) {
	        return new ProjectionBasis(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.historyFrom = source["historyFrom"];
	        this.historyTo = source["historyTo"];
	        this.completeMonths = source["completeMonths"];
	        this.poCount = source["poCount"];
	        this.asOf = source["asOf"];
	    }
	}
	export class ProjectionSeries {
	    status: string;
	    reason?: string;
	    method: string;
	    basis: ProjectionBasis;
	    buckets: ProjectedBucket[];

	    static createFrom(source: any = {}) {
	        return new ProjectionSeries(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = source["status"];
	        this.reason = source["reason"];
	        this.method = source["method"];
	        this.basis = this.convertValues(source["basis"], ProjectionBasis);
	        this.buckets = this.convertValues(source["buckets"], ProjectedBucket);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Projection {
	    monthly: ProjectionSeries;
	    yearly: ProjectionSeries;

	    static createFrom(source: any = {}) {
	        return new Projection(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.monthly = this.convertValues(source["monthly"], ProjectionSeries);
	        this.yearly = this.convertValues(source["yearly"], ProjectionSeries);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


	export class Query {
	    from: string;
	    to: string;
	    bucket: string;
	    category: string;
	    currency: string;

	    static createFrom(source: any = {}) {
	        return new Query(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.from = source["from"];
	        this.to = source["to"];
	        this.bucket = source["bucket"];
	        this.category = source["category"];
	        this.currency = source["currency"];
	    }
	}
	export class VarianceSummary {
	    quantityExtraIncomeAmountMinor: number;
	    quantityExtraIncomeMarginMinor: number;
	    unsoldAmountMinor: number;
	    unsoldMarginMinor: number;
	    closedLossAmountMinor: number;
	    closedLossMarginMinor: number;
	    priceExtraIncomeMinor: number;
	    priceLossMinor: number;
	    netRealizedVarianceAmountMinor: number;
	    netRealizedVarianceMarginMinor: number;

	    static createFrom(source: any = {}) {
	        return new VarianceSummary(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.quantityExtraIncomeAmountMinor = source["quantityExtraIncomeAmountMinor"];
	        this.quantityExtraIncomeMarginMinor = source["quantityExtraIncomeMarginMinor"];
	        this.unsoldAmountMinor = source["unsoldAmountMinor"];
	        this.unsoldMarginMinor = source["unsoldMarginMinor"];
	        this.closedLossAmountMinor = source["closedLossAmountMinor"];
	        this.closedLossMarginMinor = source["closedLossMarginMinor"];
	        this.priceExtraIncomeMinor = source["priceExtraIncomeMinor"];
	        this.priceLossMinor = source["priceLossMinor"];
	        this.netRealizedVarianceAmountMinor = source["netRealizedVarianceAmountMinor"];
	        this.netRealizedVarianceMarginMinor = source["netRealizedVarianceMarginMinor"];
	    }
	}
	export class Report {
	    generatedAt: string;
	    asOf: string;
	    filter: Query;
	    company: Company;
	    population: Population;
	    totals: Metrics;
	    pipeline: PipelineSummary;
	    variance: VarianceSummary;
	    periods: Period[];
	    categories: Category[];
	    categorySeries: CategorySeries[];
	    projection: Projection;
	    currentProjection: CurrentProjection;
	    monthSummary?: MonthSummary;
	    notes: Note[];

	    static createFrom(source: any = {}) {
	        return new Report(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.generatedAt = source["generatedAt"];
	        this.asOf = source["asOf"];
	        this.filter = this.convertValues(source["filter"], Query);
	        this.company = this.convertValues(source["company"], Company);
	        this.population = this.convertValues(source["population"], Population);
	        this.totals = this.convertValues(source["totals"], Metrics);
	        this.pipeline = this.convertValues(source["pipeline"], PipelineSummary);
	        this.variance = this.convertValues(source["variance"], VarianceSummary);
	        this.periods = this.convertValues(source["periods"], Period);
	        this.categories = this.convertValues(source["categories"], Category);
	        this.categorySeries = this.convertValues(source["categorySeries"], CategorySeries);
	        this.projection = this.convertValues(source["projection"], Projection);
	        this.currentProjection = this.convertValues(source["currentProjection"], CurrentProjection);
	        this.monthSummary = this.convertValues(source["monthSummary"], MonthSummary);
	        this.notes = this.convertValues(source["notes"], Note);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace quotation {

	export class DescriptionLine {
	    No: string;
	    Text: string;

	    static createFrom(source: any = {}) {
	        return new DescriptionLine(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.No = source["No"];
	        this.Text = source["Text"];
	    }
	}

}

export namespace store {

	export class RevisionTotals {
	    OriginalSubtotal: number;
	    OriginalDiscount: number;
	    OriginalGrand: number;
	    MarginalizedSubtotal: number;
	    MarginalizedDiscount: number;
	    MarginalizedGrand: number;
	    TaxAmount: number;
	    MarginalizedGrandAfterTax: number;
	    ProfitAmount: number;
	    NettProfit: number;
	    PpnAmount: number;
	    CustomerGrandTotal: number;

	    static createFrom(source: any = {}) {
	        return new RevisionTotals(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.OriginalSubtotal = source["OriginalSubtotal"];
	        this.OriginalDiscount = source["OriginalDiscount"];
	        this.OriginalGrand = source["OriginalGrand"];
	        this.MarginalizedSubtotal = source["MarginalizedSubtotal"];
	        this.MarginalizedDiscount = source["MarginalizedDiscount"];
	        this.MarginalizedGrand = source["MarginalizedGrand"];
	        this.TaxAmount = source["TaxAmount"];
	        this.MarginalizedGrandAfterTax = source["MarginalizedGrandAfterTax"];
	        this.ProfitAmount = source["ProfitAmount"];
	        this.NettProfit = source["NettProfit"];
	        this.PpnAmount = source["PpnAmount"];
	        this.CustomerGrandTotal = source["CustomerGrandTotal"];
	    }
	}
	export class RevisionSubSubItem {
	    SubSubNo: number;
	    Description: string;

	    static createFrom(source: any = {}) {
	        return new RevisionSubSubItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.SubSubNo = source["SubSubNo"];
	        this.Description = source["Description"];
	    }
	}
	export class RevisionSubItem {
	    SubNo: number;
	    Description: string;
	    UoM: string;
	    UnitCost: number;
	    UnitPrice: number;
	    MarginAmount: number;
	    Total: number;
	    Qty: number;
	    ListUnitPrice: number;
	    DiscountAmount: number;
	    MarginPercent: number;
	    DiscountPercent: number;
	    MarginEnabled: boolean;
	    DiscountEnabled: boolean;
	    SubSubItems: RevisionSubSubItem[];

	    static createFrom(source: any = {}) {
	        return new RevisionSubItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.SubNo = source["SubNo"];
	        this.Description = source["Description"];
	        this.UoM = source["UoM"];
	        this.UnitCost = source["UnitCost"];
	        this.UnitPrice = source["UnitPrice"];
	        this.MarginAmount = source["MarginAmount"];
	        this.Total = source["Total"];
	        this.Qty = source["Qty"];
	        this.ListUnitPrice = source["ListUnitPrice"];
	        this.DiscountAmount = source["DiscountAmount"];
	        this.MarginPercent = source["MarginPercent"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.SubSubItems = this.convertValues(source["SubSubItems"], RevisionSubSubItem);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RevisionItem {
	    Description: string;
	    UoM: string;
	    ItemNo: number;
	    Qty: number;
	    UnitPrice: number;
	    MarginAmount: number;
	    OriginalTotal: number;
	    MarginalizedUnitPrice: number;
	    MarginalizedTotal: number;
	    ListUnitPrice: number;
	    DiscountAmount: number;
	    MarginPercent: number;
	    DiscountPercent: number;
	    MarginEnabled: boolean;
	    DiscountEnabled: boolean;
	    ShowSubPrices: boolean;
	    SubItems: RevisionSubItem[];

	    static createFrom(source: any = {}) {
	        return new RevisionItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Description = source["Description"];
	        this.UoM = source["UoM"];
	        this.ItemNo = source["ItemNo"];
	        this.Qty = source["Qty"];
	        this.UnitPrice = source["UnitPrice"];
	        this.MarginAmount = source["MarginAmount"];
	        this.OriginalTotal = source["OriginalTotal"];
	        this.MarginalizedUnitPrice = source["MarginalizedUnitPrice"];
	        this.MarginalizedTotal = source["MarginalizedTotal"];
	        this.ListUnitPrice = source["ListUnitPrice"];
	        this.DiscountAmount = source["DiscountAmount"];
	        this.MarginPercent = source["MarginPercent"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.MarginEnabled = source["MarginEnabled"];
	        this.DiscountEnabled = source["DiscountEnabled"];
	        this.ShowSubPrices = source["ShowSubPrices"];
	        this.SubItems = this.convertValues(source["SubItems"], RevisionSubItem);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RevisionDraft {
	    TaxCategory: string;
	    PDFPath: string;
	    CustomerName: string;
	    CustomerAddress: string;
	    QuotationUUID: string;
	    RecipientName: string;
	    RecipientAddress: string;
	    Subject: string;
	    Note: string;
	    Incoterm: string;
	    IssuerName: string;
	    Currency: string;
	    CanonicalSHA256: string;
	    SigKeyID: string;
	    Signature: string;
	    TaxZone: string;
	    DocumentHash: string;
	    ServiceCategory: string;
	    QuoteNumber: string;
	    HTMLSnapshot: string;
	    TaxType: string;
	    Items: RevisionItem[];
	    PDFData: number[];
	    Totals: RevisionTotals;
	    TaxRateBps: number;
	    CustomerCode: number;
	    DiscountPercent: number;
	    LeadTimeDays: number;
	    LeadTimeYears: number;
	    LeadTimeMonths: number;
	    LeadTimeWeeks: number;
	    PaymentTermDays: number;
	    ValidityDays: number;
	    RevisionNumber: number;

	    static createFrom(source: any = {}) {
	        return new RevisionDraft(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.TaxCategory = source["TaxCategory"];
	        this.PDFPath = source["PDFPath"];
	        this.CustomerName = source["CustomerName"];
	        this.CustomerAddress = source["CustomerAddress"];
	        this.QuotationUUID = source["QuotationUUID"];
	        this.RecipientName = source["RecipientName"];
	        this.RecipientAddress = source["RecipientAddress"];
	        this.Subject = source["Subject"];
	        this.Note = source["Note"];
	        this.Incoterm = source["Incoterm"];
	        this.IssuerName = source["IssuerName"];
	        this.Currency = source["Currency"];
	        this.CanonicalSHA256 = source["CanonicalSHA256"];
	        this.SigKeyID = source["SigKeyID"];
	        this.Signature = source["Signature"];
	        this.TaxZone = source["TaxZone"];
	        this.DocumentHash = source["DocumentHash"];
	        this.ServiceCategory = source["ServiceCategory"];
	        this.QuoteNumber = source["QuoteNumber"];
	        this.HTMLSnapshot = source["HTMLSnapshot"];
	        this.TaxType = source["TaxType"];
	        this.Items = this.convertValues(source["Items"], RevisionItem);
	        this.PDFData = source["PDFData"];
	        this.Totals = this.convertValues(source["Totals"], RevisionTotals);
	        this.TaxRateBps = source["TaxRateBps"];
	        this.CustomerCode = source["CustomerCode"];
	        this.DiscountPercent = source["DiscountPercent"];
	        this.LeadTimeDays = source["LeadTimeDays"];
	        this.LeadTimeYears = source["LeadTimeYears"];
	        this.LeadTimeMonths = source["LeadTimeMonths"];
	        this.LeadTimeWeeks = source["LeadTimeWeeks"];
	        this.PaymentTermDays = source["PaymentTermDays"];
	        this.ValidityDays = source["ValidityDays"];
	        this.RevisionNumber = source["RevisionNumber"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}




	export class Store {


	    static createFrom(source: any = {}) {
	        return new Store(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);

	    }
	}

}

