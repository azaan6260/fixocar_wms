/**
 * AutoCraft Workshop Management Tool - TypeScript Definitions
 */

export type UserRole = 
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'FLOOR_MANAGER'
  | 'SERVICE_ADVISOR'
  | 'MECHANIC'
  | 'DENTER'
  | 'PAINTER'
  | 'DELIVERY_BOY'
  | 'VENDOR'
  | 'CUSTOMER';

export type SpecializedTeam = 
  | 'Mechanical'
  | 'Denting'
  | 'Paint'
  | 'Detailing & Washing'
  | 'Sublet / Lathe'
  | 'Logistics'
  | 'Management';

export type EmployeeStatus = 'AVAILABLE' | 'BUSY' | 'OFF_DUTY';

export interface City {
  id: string;
  name: string;
  state?: string;
  latitude?: number;
  longitude?: number;
  serviceRadiusKm?: number;
  isActive?: boolean;
  createdAt?: string;
}

export interface Workshop {
  id: string;
  name: string;
  code?: string;
  cityId: string;
  cityName: string;
  address: string;
  phone: string;
  isCars24Partner: boolean; // Flag to activate workshop as Cars24 vendor partner
  managerName?: string;
  createdAt?: string;
}

export interface Employee {
  id: string;
  name: string;
  role: UserRole;
  phone: string;
  email: string;
  specializedTeam: SpecializedTeam;
  status: EmployeeStatus;
  avatarUrl?: string;
  activeJobsCount: number;
  loginId?: string;
  password?: string;
  baseSalary?: number;
  employmentType?: 'PAYROLL' | 'CONTRACT'; // Payroll (Full-Time) vs Contract Basis (Piece-rate per job)
  cityId?: string;
  cityName?: string;
  workshopId?: string;
  workshopName?: string;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  date: string;
  clockInTime?: string;
  clockOutTime?: string;
  status: 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'ON_LEAVE';
  clockInLocation?: string;
  clockOutLocation?: string;
  photoUrl?: string;
}

export interface SalaryRecord {
  id: string;
  employeeId: string;
  month: string; // YYYY-MM
  baseSalary: number;
  deductions: number;
  bonuses: number;
  netPay: number;
  status: 'PENDING' | 'TRANSFERRED';
  transferDate?: string;
}

export type InventoryCategory = 
  | 'SPARES'
  | 'CONSUMABLES'
  | 'OILS_LUBRICANTS'
  | 'TYRES_BATTERIES'
  | 'ELECTRICAL'
  | 'DETAILING_WASH'
  | 'TOOLS_EQUIPMENT';

export interface InventoryItem {
  id: string;
  name: string;
  partNumber: string;
  category: InventoryCategory;
  stockQuantity: number;
  unit: 'Pcs' | 'Liters' | 'Kgs' | 'Sets' | 'Packs' | 'Bottles' | 'Cans';
  minStockAlert: number;
  unitCost: number;       // Purchase / cost price
  sellingPrice: number;   // Customer billing price
  supplierVendorId?: string;
  supplierVendorName?: string;
  shelfLocation?: string;
  workshopId?: string;
  workshopName?: string;
  lastRestockedAt?: string;
}

export interface InventoryConsumptionRecord {
  id: string;
  inventoryItemId: string;
  itemName: string;
  jobCardId: string;
  taskId: string;
  requisitionId?: string;
  partNumber?: string;
  quantityConsumed: number;
  unitPrice: number;
  totalCost: number;
  consumedByEmployeeId?: string;
  consumedByEmployeeName?: string;
  consumedAt: string;
}

export type VendorCategory = 
  | 'PARTS_SUPPLIER'
  | 'WASHING'
  | 'LATHE_WORK'
  | 'ELECTRICIAN'
  | 'ALIGNMENT'
  | 'OTHER';

export type PaymentMode = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';

export interface ContractorPayoutRecord {
  jobCardId: string;
  jobCardNumber: string;
  vehicleReg: string;
  vehicleModel: string;
  isCars24: boolean;
  taskId: string;
  taskTitle: string;
  category: string;
  assignedToName?: string;
  assignedToId?: string;
  customerPrice: number;
  contractorPayout: number;
  painterPayout: number;
  denterPayout: number;
  workshopMargin: number;
  taskStatus: string;
  jobCardStatus: string;
  billFinalizedAt?: string;
  workshopId?: string;
  workshopName?: string;
}

export interface ContractorPaymentRecord {
  id: string; // e.g. "CPAY-2026-101"
  contractorId: string; // Employee ID or Vendor ID or Name key
  contractorName: string;
  roleOrCategory?: string; // e.g. "PAINTER" | "DENTER" | "MECHANIC" | "VENDOR"
  amount: number;
  paymentMode: PaymentMode;
  transactionRef?: string;
  notes?: string;
  paidByEmployeeId: string;
  paidByEmployeeName: string;
  paidAt: string; // ISO string
  workshopId?: string;
  workshopName?: string;
}

export interface VendorPaymentRecord {
  id: string; // e.g. "VPAY-2026-101"
  vendorId: string;
  vendorName: string;
  amount: number;
  paymentMode: PaymentMode;
  transactionRef?: string;
  notes?: string;
  paidByEmployeeId: string;
  paidByEmployeeName: string;
  paidAt: string; // ISO string
  workshopId?: string;
  workshopName?: string;
}

export interface ContractorAccountSummary {
  contractorId: string;
  contractorName: string;
  roleOrCategory: string;
  phone?: string;
  totalAccruedEarnings: number;
  totalPaymentsReceived: number;
  netBalancePayable: number;
  taskAllotments: ContractorPayoutRecord[];
  paymentHistory: ContractorPaymentRecord[];
}

export interface VendorAccountSummary {
  vendorId: string;
  vendorName: string;
  category: VendorCategory | string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  totalAccruedBills: number;
  totalPaymentsMade: number;
  netOutstandingBalance: number;
  purchaseOrders: PurchaseOrder[];
  outsourcedTasks: JobTask[];
  paymentHistory: VendorPaymentRecord[];
}

export interface Vendor {
  id: string;
  name: string;
  category: VendorCategory;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  outstandingBalance: number;
  rating: number; // 1-5
  loginId?: string;
  password?: string;
}

export interface AuthUser {
  id: string; // Employee ID (emp-101) or Vendor ID (ven-201) or Customer ID or Admin ID
  name: string;
  loginId: string;
  email: string;
  phone?: string;
  role: UserRole;
  userType: 'EMPLOYEE' | 'CONTRACTOR' | 'VENDOR' | 'CUSTOMER' | 'ADMIN';
  employeeId?: string;
  vendorId?: string;
  customerId?: string;
  specializedTeam?: SpecializedTeam;
  workshopId?: string;
  workshopName?: string;
  cityId?: string;
  cityName?: string;
  employmentType?: 'PAYROLL' | 'CONTRACT';
  loggedInAt?: string;
}

export type JobCardStatus = 
  | 'CREATED'
  | 'INSPECTION'
  | 'JOB_ALLOCATED'
  | 'IN_PROGRESS'
  | 'ESTIMATE_PENDING'
  | 'QC_PENDING'
  | 'PDI_QC'
  | 'READY_FOR_DELIVERY'
  | 'OUT_FOR_DELIVERY'
  | 'RFC' // Ready for Collection / Checkout (RFC)
  | 'DELIVERED'
  | 'CLOSED';

export type TaskCategory = 
  | 'MECHANICAL'
  | 'DENTING'
  | 'PAINT'
  | 'SUBLET_VENDOR'
  | 'WASHING'
  | 'INSPECTION'
  | 'PARTS'
  | 'ACCESSORIES'
  | 'LATHE_WORK'
  | 'ALIGNMENT_BALANCING'
  | 'TYRE_WORK'
  | 'SERVICE';

export type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'ON_HOLD';

export interface TaskPartItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice?: number;
  totalPrice?: number;
  partNumber?: string;
  type: 'PART' | 'CONSUMABLE' | 'LABOR';
  isApproved: boolean;
  addedAt: string;
  hsnCode?: string;
  gstRate?: number;
  isTaxInclusive?: boolean;
}

export type RequisitionStatus = 
  | 'PENDING_APPROVAL' 
  | 'AWAITING_CUSTOMER_APPROVAL'
  | 'APPROVED' 
  | 'ORDERED' 
  | 'RECEIVED' 
  | 'CONSUMED' 
  | 'REJECTED';

export interface ProposedAdditionalTask {
  id: string;
  title: string;
  category: TaskCategory;
  partPrice: number;
  labourPrice: number;
  customerPrice: number;
  isContractBasis?: boolean;
  contractorPayout?: number;
  assignedToId?: string;
  assignedToName?: string;
  createdTaskId?: string;
  notes?: string;
}

export interface TaskRequisition {
  id: string;
  taskId: string;
  jobCardId: string;
  requestedByEmployeeId: string;
  requestedByEmployeeName: string;
  title: string;
  itemType: 'PART' | 'CONSUMABLE' | 'ADDITIONAL_WORK';
  quantity: number;
  urgency?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  reason?: string;
  suggestedPrice?: number;
  approvedPrice?: number;
  purchasedPrice?: number;
  vendorName?: string;
  vendorInvoiceNo?: string;
  status: RequisitionStatus;
  managerNotes?: string;
  createdAt: string;
  approvedAt?: string;
  orderedAt?: string;
  receivedAt?: string;
  consumedAt?: string;
  partNumber?: string;
  inventoryItemId?: string;
  hsnCode?: string;
  gstRate?: number;
  partPrice?: number;
  labourPrice?: number;
  customerPrice?: number;
  cars24Price?: number;
  isContractBasis?: boolean;
  contractorPayout?: number;
  category?: TaskCategory;
  assignedToId?: string;
  assignedToName?: string;
  isTaxInclusive?: boolean;
  photoUrl?: string;
  videoUrl?: string;
  concernId?: string;
  approvalRoute?: 'CUSTOMER' | 'MANAGER_CARS24';
  proposedTasks?: ProposedAdditionalTask[];
}

export interface TaskConcern {
  id: string;
  taskId: string;
  jobCardId: string;
  raisedByEmployeeId: string;
  raisedByEmployeeName: string;
  issueDescription: string;
  urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  resolutionNotes?: string;
  createdAt: string;
}

export type OutsourceStatus = 
  | 'PENDING_DISPATCH' 
  | 'SENT_TO_VENDOR' 
  | 'WORK_IN_PROGRESS' 
  | 'COMPLETED_BY_VENDOR' 
  | 'RECEIVED_BACK' 
  | 'PAID_SETTLED';

export type PaintScope = 'FULL_OUTER' | 'PARTIAL_TOUCHUP' | 'INSIDE_JAMB' | 'FULL_OUTER_AND_INSIDE';

export interface JobTask {
  id: string;
  jobCardId: string;
  title: string;
  category: TaskCategory;
  assignedToId?: string; // Employee ID or Vendor ID
  assignedToName?: string;
  assignedType: 'EMPLOYEE' | 'VENDOR';
  estimatedCost: number;
  customerPrice: number;
  status: TaskStatus;
  requiresCustomerApproval: boolean;
  isCustomerApproved?: boolean | null; // true, false (rejected), null (pending)
  rejectionReason?: string;
  notes?: string;
  completedAt?: string;
  isAdditionalWork?: boolean; // Flagged when extra work is raised during repair
  additionalWorkRequestedBy?: string;
  additionalWorkRequestedAt?: string;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  linkedRequisitionId?: string;
  additionalWorkPhotoUrl?: string;
  additionalWorkVideoUrl?: string;
  partsList?: TaskPartItem[];
  requisitions?: TaskRequisition[];
  concerns?: TaskConcern[];
  isContractBasis?: boolean;
  contractorPayout?: number;
  painterPayout?: number;
  denterPayout?: number;
  pairedDenterId?: string;
  pairedDenterName?: string;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  assignedPainterId?: string;
  assignedPainterName?: string;
  assignedDenterId?: string;
  assignedDenterName?: string;
  vendorName?: string;
  standardJobId?: string;
  panelKey?: string; // e.g. 'door_rhs_rear', 'hood_bonnet', 'bumper_front'
  panelNameEn?: string; // e.g. 'Door RHS Rear'
  paintScope?: PaintScope; // 'FULL_OUTER' | 'PARTIAL_TOUCHUP' | 'INSIDE_JAMB' | 'FULL_OUTER_AND_INSIDE'
  hsnCode?: string;
  gstRate?: number;
  // Detailed Rate Breakdown (Inclusive of Taxes)
  partPrice?: number;
  labourPrice?: number;
  retailPrice?: number;
  cars24Price?: number;
  isTaxInclusive?: boolean;
  // Outsourced Job fields
  isOutsourced?: boolean;
  outsourcedVendorId?: string;
  outsourcedVendorName?: string;
  outsourcedCost?: number;
  vendorInvoiceNumber?: string;
  outsourceStatus?: OutsourceStatus;
  expectedReturnDate?: string;
  outsourceNotes?: string;
  outsourceChallanNumber?: string;
  outsourcedAt?: string;
  receivedBackAt?: string;
  proofMedia?: ProofMediaItem[]; // Attached photos and videos for this specific task
}

export interface QCCheckitem {
  id: string;
  label: string;
  category: 'ENGINE' | 'BODY' | 'INTERIOR' | 'ELECTRICAL' | 'TEST_DRIVE';
  isPassed: boolean;
  notes?: string;
}

export type FuelType = 'Petrol' | 'Diesel' | 'CNG' | 'EV' | 'Hybrid' | 'LPG';

export interface CarModelRecord {
  id: string;
  make: string;
  model: string;
  category: 'Hatchback' | 'Sedan' | 'Compact SUV' | 'SUV' | 'MUV' | 'Luxury' | 'EV' | 'Commercial';
  variants: string[];
  fuelTypes: FuelType[];
  engineDisplacement?: string;
  engineOilSpec?: string;
  coolantSpec?: string;
  recommendedPsi?: string;
  isPopular?: boolean;
  notes?: string;
  createdAt?: string;
}

export interface Vehicle {
  registrationNumber: string;
  make: string;
  model: string;
  variant?: string;
  fuelType?: FuelType | string;
  year: number;
  color: string;
  vin?: string;
  fuelLevel: number; // percentage 0 - 100
  mileage: number; // in km
  photoUrl?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
}

export interface CustomerUser {
  id: string;
  name: string;
  phone: string;
  email: string;
  address?: string;
  city?: string;
  isLoggedIn: boolean;
  loggedInAt?: string;
}

export interface CustomerVehicleRecord {
  id: string;
  customerPhone: string;
  registrationNumber: string;
  make: string;
  model: string;
  variant?: string;
  year: number;
  color: string;
  fuelType: FuelType;
  mileage: number;
  vin?: string;
  notes?: string;
  addedAt: string;
}

export type DeliveryStatus = 
  | 'ASSIGNED'
  | 'EN_ROUTE_PICKUP'
  | 'VEHICLE_PICKED'
  | 'AT_WORKSHOP'
  | 'OUT_FOR_DELIVERY'
  | 'ARRIVED_AT_DESTINATION'
  | 'DELIVERED';

export type PaymentMethod = 'CASH' | 'CARD' | 'UPI' | 'ONLINE_LINK';
export type PaymentStatus = 'PENDING' | 'COLLECTED' | 'REFUNDED';

export interface DeliveryRecord {
  id: string;
  jobCardId: string;
  vehicleReg: string;
  customerName: string;
  customerPhone: string;
  deliveryBoyId: string;
  deliveryBoyName: string;
  deliveryBoyPhone: string;
  type: 'PICKUP' | 'DELIVERY';
  pickupAddress: string;
  deliveryAddress: string;
  status: DeliveryStatus;
  totalAmountDue: number;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  collectedAt?: string;
  currentLat: number;
  currentLng: number;
  destinationLat: number;
  destinationLng: number;
  etaMinutes: number;
  notes?: string;
}

export interface StandardJob {
  id: string;
  title: string;
  category: TaskCategory;
  panelKey?: string;      // e.g. 'door_rhs_rear', 'hood_bonnet', 'bumper_front'
  panelNameEn?: string;   // e.g. 'Door RHS Rear'
  paintScope?: PaintScope; // 'FULL_OUTER' | 'PARTIAL_TOUCHUP' | 'INSIDE_JAMB' | 'FULL_OUTER_AND_INSIDE'
  retailPrice: number;    // Customer price for Retail vehicles (Full Outer)
  cars24Price: number;    // B2B Customer price for Cars24 fleet (Full Outer)
  retailPartialPrice?: number;   // Partial paint price for Retail
  cars24PartialPrice?: number;   // Partial paint price for Cars24
  retailInsidePrice?: number;    // Inside paint price for Retail
  cars24InsidePrice?: number;    // Inside paint price for Cars24
  retailFullOuterInsidePrice?: number; // Full Outer + Inside paint price for Retail
  cars24FullOuterInsidePrice?: number; // Full Outer + Inside paint price for Cars24
  isContractBasis: boolean; // True for Denting, Painting, Sublet
  // Retail Contract Rates
  retailPainterPayout?: number;  // Painter payout for Retail vehicles
  retailDenterPayout?: number;   // Denter payout for Retail vehicles
  retailContractorPayout?: number; // Combined payout for Retail
  // Cars24 Contract Rates
  cars24PainterPayout?: number;  // Painter payout for Cars24 fleet
  cars24DenterPayout?: number;   // Denter payout for Cars24 fleet
  cars24ContractorPayout?: number; // Combined payout for Cars24
  // General / Fallback Contract Rates
  contractorPayout: number; // Total direct payout reserved for painter + denter
  painterPayout?: number;   // Specific payout to Painter
  denterPayout?: number;    // Specific payout to Denter
  estimatedHours: number;
  hsnSacCode?: string;
  requiresCustomerApproval?: boolean;
  description?: string;
  // Part & Labour Rate Breakdown (Inclusive of Taxes)
  partPrice?: number;
  labourPrice?: number;
  retailPartPrice?: number;
  retailLabourPrice?: number;
  cars24PartPrice?: number;
  cars24LabourPrice?: number;
  isTaxInclusive?: boolean;
  isActive?: boolean;
  gstRate?: number;
  showOnWebsite?: boolean;
  isFeatured?: boolean;
  includedFeatures?: string[];
}

export interface StandardServicePackage {
  id: string;
  name: string;
  tagline: string;
  basePrice: number;
  estimatedHours: number;
  includedTasks: {
    title: string;
    category: TaskCategory;
    defaultTeam: SpecializedTeam;
    estimatedCost: number;
    price: number;
  }[];
}

export interface PurchaseOrder {
  id: string;
  jobCardId: string;
  vehicleReg: string;
  vendorId: string;
  vendorName: string;
  category: VendorCategory;
  itemDescription: string;
  amount: number;
  status: 'ISSUED' | 'IN_TRANSIT' | 'DELIVERED' | 'PAID';
  createdAt: string;
}

export interface CityServiceOffering {
  id: string;
  title: string;
  category: TaskCategory;
  description: string;
  tagline: string;
  estimatedHours: number;
  cityPrices: Record<string, number>; // City Name -> Price in INR
  includedFeatures: string[];
  isPopular?: boolean;
}

export interface ServiceBookingRequest {
  id: string;
  city: string;
  serviceId: string;
  serviceTitle: string;
  price: number;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  vehicleNumber: string;
  vehicleMakeModel: string;
  preferredDate: string;
  preferredTimeSlot: string;
  address: string;
  pickupNeeded: boolean;
  notes?: string;
  createdAt: string;
  status: 'BOOKED' | 'CONFIRMED' | 'IN_REPAIR' | 'COMPLETED' | 'CANCELLED';
  createdJobCardId?: string;
}

export const INDIAN_CITIES = [
  'Mumbai',
  'Delhi NCR',
  'Bengaluru',
  'Hyderabad',
  'Pune',
  'Chennai',
  'Jaipur',
  'Ahmedabad',
  'Chandigarh',
  'Kolkata',
  'Lucknow'
] as const;

export type IndianCity = typeof INDIAN_CITIES[number];

export type CheckInStatus = 
  | 'CHECKED_IN'            // Gate Check-in completed, vehicle idle in workshop
  | 'PDI_IN_PROGRESS'       // Pre-delivery / preliminary inspection in progress
  | 'IDLE_AWAITING_PI'       // Vehicle in workshop, waiting for Cars24 WSM Preliminary Inspection / Estimate Approval
  | 'AWAITING_JOB_CARD'      // Inspection completed, waiting for Job Card creation
  | 'JOB_CARD_CREATED'       // Job Card active & vehicle under repair in workshop
  | 'INVOICED'               // Repair/service invoice generated
  | 'READY_PENDING_DISPATCH' // QC & Invoice completed, physically in workshop awaiting driver pickup
  | 'DELIVERED'              // Vehicle delivered to driver/customer
  | 'CHECKED_OUT';          // Driver arrived, exit photo captured, vehicle physically departed workshop

export interface VehicleCheckIn {
  id: string; // e.g. "GATE-2026-101"
  registrationNumber: string; // e.g. "MH02CB9988"
  make: string;
  model: string;
  variant?: string;
  fuelType?: FuelType | string;
  color?: string;
  fuelLevel?: number;
  mileage?: number;
  
  // Ownership & Fleet Partner
  isCars24: boolean;
  cars24RefNo?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;

  // City & Workshop Assignment
  cityId?: string;
  cityName?: string;
  workshopId?: string;
  workshopName?: string;

  // Gate Check-In Details
  checkedInAt: string;
  checkedInById?: string;
  checkedInByName?: string;
  
  // Arrival Driver & Vehicle Verification
  checkInDriverName: string;
  checkInDriverPhone: string;
  checkInPhotoWithDriverUrl?: string; // Photo of car with driver upon gate arrival
  checkInNotes?: string;

  // Work Order Ref (e.g. customer-specific or B2B requests)
  workOrderNo?: string;
  workOrderNotes?: string;

  // Workshop Status
  status: CheckInStatus;
  jobCardId?: string; // Linked Job Card ID if created

  // Departure Check-Out Details
  checkedOutAt?: string;
  checkedOutById?: string;
  checkedOutByName?: string;
  checkOutDriverName?: string;
  checkOutDriverPhone?: string;
  checkOutPhotoWithDriverUrl?: string; // Photo of car with driver upon gate exit
  checkOutDriverSignatureUrl?: string; // Digital signature captured at gate
  checkOutNotes?: string;
}

export interface JobCardComment {
  id: string;
  jobCardId: string;
  authorName: string;
  authorRole: string;
  text: string;
  timestamp: string;
}

export interface JobCardHistoryRecord {
  id: string;
  jobCardId: string;
  previousStatus?: string;
  newStatus: string;
  actionType: string;
  changedById?: string;
  changedByName?: string;
  changedByRole?: string;
  notes?: string;
  metadata?: any;
  createdAt: string;
}

export interface JobCard {
  id: string; // e.g. "JC-2026-104"
  jobCardNumber?: string;
  createdAt: string;
  estimatedCompletionDate: string;
  isUrgent?: boolean; // Flag to prioritize job card in Daily Standup Huddle
  huddleNotes?: string; // Specific daily standup notes, impediments or blockers for this vehicle
  vehicle: Vehicle;
  customer: Customer;
  status: JobCardStatus;
  serviceType: 'STANDARD_PACKAGE' | 'CUSTOM_REPAIR' | 'ACCIDENT_BODYWORK';
  packageName?: string;
  floorManagerId?: string;
  floorManagerName?: string;
  assignedAdvisorId?: string;
  assignedManagerId?: string;
  cityId?: string;
  cityName?: string;
  workshopId?: string;
  workshopName?: string;
  isCars24?: boolean; // Flag if this is a Cars24 fleet car
  cars24RefNo?: string;
  workOrderNo?: string; // Optional customer work order or job reference number
  workOrderNotes?: string; // List of customer-demanded tasks / symptoms / work orders
  tasks: JobTask[];
  qcChecklist: QCCheckitem[];
  qcPassed: boolean;
  qcNotes?: string;
  qcPassedAt?: string;
  pickupRequested: boolean;
  deliveryRequested: boolean;
  deliveryRecordId?: string;
  discount: number;
  taxRate: number; // percentage e.g. 18
  advancePaid: number;
  bayName?: string;
  nextServiceDueDate?: string;
  insuranceCompany?: string;
  policyNumber?: string;
  claimNumber?: string;
  surveyorName?: string;
  surveyorStatus?: 'NOT_ASSIGNED' | 'SURVEY_PENDING' | 'APPROVED' | 'REJECTED';
  deductibleAmount?: number;
  notes?: string;
  comments?: JobCardComment[];

  // GST Tax Invoice Fields
  workshopGstin?: string;
  customerGstin?: string;
  stateCode?: string;
  isInterstate?: boolean;
  invoiceNumber?: string;
  invoiceDate?: string;
  customItemTaxRates?: Record<string, { hsnCode: string; gstRate: number }>;

  // Gate Pass & Physical Workshop Check-In / Check-Out Tracking
  isCheckedIn?: boolean;
  checkInRecordId?: string;
  checkedInAt?: string;
  checkInDriverName?: string;
  checkInDriverPhone?: string;
  checkInPhotoWithDriverUrl?: string;
  
  checkedOutAt?: string;
  checkOutDriverName?: string;
  checkOutDriverPhone?: string;
  checkOutPhotoWithDriverUrl?: string;
  checkOutDriverSignatureUrl?: string;

  // Supabase Proof of Work Media (HD Photos & Videos)
  proofMedia?: ProofMediaItem[];

  // Supabase Storage Job Attachments ('job-attachments' bucket)
  attachments?: JobAttachment[];
}

export interface JobAttachmentUploader {
  id?: string;
  name: string;
  role?: string;
}

export interface JobAttachment {
  id: string;
  jobCardId: string;
  taskId?: string;
  taskTitle?: string;
  url: string; // Public Supabase Storage URL
  storagePath: string; // Path within 'job-attachments' bucket e.g. "JC-2026-104/1726210000_photo.jpg"
  storageBucket: string; // 'job-attachments'
  fileName: string;
  fileType: 'image' | 'video';
  mimeType?: string;
  fileSize?: number; // compressed file size in bytes
  originalSize?: number; // uncompressed original size in bytes
  compressionRatio?: number; // percentage saved e.g. 74 (%)
  timestamp: string; // ISO string upload time
  uploader: JobAttachmentUploader;
  caption?: string;
  category?: ProofMediaCategory | string;
}

export type ProofMediaCategory = 
  | 'INTAKE'
  | 'BEFORE_REPAIR'
  | 'DURING_REPAIR'
  | 'AFTER_REPAIR_QC'
  | 'DEFECTIVE_PART'
  | 'GATE_EXIT'
  | 'CUSTOMER_APPROVAL_NEEDED'
  | 'OTHER';

export interface ProofMediaItem {
  id: string;
  jobCardId: string;
  taskId?: string; // Optional specific job/task within the job card
  taskTitle?: string; // e.g. "Brake Pads Replacement"
  vehicleNumber?: string;
  customerName?: string;
  customerPhone?: string;
  mediaType: 'image' | 'video';
  url: string; // Public Supabase Storage URL
  storagePath?: string; // Path in bucket e.g. "proof-of-work/JC-2026-104/1726210000-photo.jpg"
  storageBucket?: string; // "proof-of-work"
  title: string;
  category: ProofMediaCategory;
  notes?: string;
  capturedByEmployeeId?: string;
  capturedByEmployeeName?: string;
  capturedAt: string; // ISO string
  fileSize?: number;
  originalSize?: number;
  compressionRatio?: number;
  durationSeconds?: number;
  mimeType?: string;
}

export type ExpenseCategory = 
  | 'ELECTRICITY_UTILITIES'
  | 'RENT_LEASE'
  | 'STAFF_WELFARE'
  | 'TOOLS_MAINTENANCE'
  | 'OFFICE_ADMIN'
  | 'FUEL_LOGISTICS'
  | 'STATUTORY_TAXES'
  | 'MISCELLANEOUS';

export type ExpensePaymentMode = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CREDIT_CARD' | 'PETTY_CASH';

export interface WorkshopExpense {
  id: string; // e.g. "EXP-2026-001"
  title: string;
  category: ExpenseCategory;
  amount: number;
  date: string; // "YYYY-MM-DD"
  workshopId?: string;
  workshopName?: string;
  paymentMode: ExpensePaymentMode;
  paidByName: string;
  vendorName?: string;
  receiptNumber?: string;
  notes?: string;
  isApproved?: boolean;
  approvedByName?: string;
  createdAt: string;
}

export function normalizeTabId(tabId: string): string {
  if (!tabId) return 'dashboard';
  const lower = tabId.toLowerCase().trim();
  if (lower === 'huddle' || lower === 'daily-huddle' || lower === 'daily_huddle') return 'daily-huddle';
  if (lower === 'gatepass' || lower === 'gate-pass' || lower === 'gate_pass' || lower === 'gate') return 'gate-pass';
  if (lower === 'jobs' || lower === 'job-cards' || lower === 'job_cards' || lower === 'jobcards') return 'job-cards';
  if (lower === 'pipeline' || lower === 'status-pipeline' || lower === 'status_pipeline') return 'status-pipeline';
  if (lower === 'rfc' || lower === 'rfc_quick' || lower === 'rfc-ready' || lower === 'rfc_ready') return 'status-pipeline';
  if (lower === 'accounting' || lower === 'accounting-expenses' || lower === 'accounting_expenses') return 'accounting-expenses';
  if (lower === 'contractor-payouts' || lower === 'contractor_payouts') return 'contractor-payouts';
  if (lower === 'standard-jobs' || lower === 'standard_jobs') return 'standard-jobs';
  if (lower === 'part-basket' || lower === 'part_basket') return 'part-basket';
  if (lower === 'outsourced-jobs' || lower === 'outsourced_jobs') return 'outsourced-jobs';
  if (lower === 'role-workspace' || lower === 'role_workspace') return 'role-workspace';
  if (lower === 'car-models' || lower === 'car_models') return 'car-models';
  if (lower === 'customer-portal' || lower === 'customer_portal') return 'customer-portal';
  if (lower === 'customers' || lower === 'crm' || lower === 'vehicles') return 'customers';
  if (lower === 'online-requests' || lower === 'bookings' || lower === 'enquiries') return 'online-requests';
  if (lower === 'city-pricing' || lower === 'city_pricing' || lower === 'service-pricing' || lower === 'website-services') return 'city-pricing';
  if (lower === 'ai-agent' || lower === 'ai_agent' || lower === 'ai' || lower === 'chatbot') return 'ai-agent';
  return lower;
}

export function isTabAllowedForRole(role: UserRole, tabId: string): boolean {
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') {
    return true;
  }

  const normalized = normalizeTabId(tabId);

  // Standard Jobs Library is strictly restricted to Administrators and hidden from Employee accounts
  if (normalized === 'standard-jobs') {
    return false;
  }

  if (role === 'FLOOR_MANAGER') {
    return [
      'dashboard',
      'ai-agent',
      'gate-pass',
      'daily-huddle',
      'car-models',
      'customers',
      'online-requests',
      'city-pricing',
      'job-cards',
      'job-cards-history',
      'status-pipeline',
      'part-basket',
      'inventory',
      'employees',
      'invoices',
      'role-workspace',
      'outsourced-jobs',
      'deliveries'
    ].includes(normalized);
  }

  if (role === 'MECHANIC' || role === 'DENTER' || role === 'PAINTER') {
    return [
      'role-workspace',
      'ai-agent',
      'job-cards',
      'job-cards-history',
      'status-pipeline',
      'daily-huddle',
      'gate-pass'
    ].includes(normalized);
  }

  if (role === 'DELIVERY_BOY') {
    return [
      'deliveries',
      'ai-agent',
      'gate-pass',
      'role-workspace'
    ].includes(normalized);
  }

  if (role === 'VENDOR') {
    return [
      'outsourced-jobs',
      'part-basket',
      'vendors',
      'role-workspace'
    ].includes(normalized);
  }

  if (role === 'CUSTOMER') {
    return [
      'customer-portal',
      'gate-pass'
    ].includes(normalized);
  }

  return true;
}

export function getDefaultTabForRole(role: UserRole): string {
  switch (role) {
    case 'MECHANIC':
    case 'DENTER':
    case 'PAINTER':
      return 'role-workspace';
    case 'DELIVERY_BOY':
      return 'deliveries';
    case 'VENDOR':
      return 'outsourced-jobs';
    case 'CUSTOMER':
      return 'customer-portal';
    default:
      return 'dashboard';
  }
}

