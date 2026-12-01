# Stock Management System - Complete Flow Documentation

## Overview
Hawi Pictures & Bridal Zone has a comprehensive **Stock Management System** for tracking makeup products, photography equipment, bridal accessories, and all consumables used in wedding services. The system provides real-time inventory tracking, automated alerts, usage reporting, and detailed analytics.

---

## System Architecture

### **Role-Based Access**

#### **1. Studio Owner (Admin)**
- Full access to all stock management features
- Create/edit categories, products, units
- Record purchases and stock adjustments
- View all usage reports and analytics
- Approve/reject employee usage reports
- Configure stock settings (thresholds, alerts)

#### **2. Stock Manager**
- Dedicated role for inventory management
- Full access to stock management dashboard
- Record purchases and stock movements
- Review employee usage reports
- Generate inventory reports
- Cannot modify system settings

#### **3. Employees (Camera Man, Makeup Artist, etc.)**
- **Limited portal access** for reporting usage
- Report products used for specific services/bookings
- Link usage to customers/brides
- View own usage history (pending/approved/rejected)
- **No access to stock levels or pricing**

---

## Core Concepts

### **1. Products**
Every item in inventory is a **Product** with:
- **Name** and description
- **Category** (Makeup, Photography Equipment, Bridal Accessories, etc.)
- **Unit** (pieces, bottles, kilograms, meters, etc.)
- **Current Quantity** (real-time stock level)
- **Purchase Price** (latest cost per unit)
- **Low Stock Threshold** (alert trigger level)
- **Stock Status**: 
  - ✅ **In Stock** (above threshold)
  - ⚠️ **Low Stock** (at or below threshold, but >0)
  - 🚫 **Out of Stock** (quantity = 0)
- **Expiry Date** (from purchase batches)

### **2. Categories**
Products are organized into **Categories**:
- Makeup & Cosmetics
- Photography Equipment
- Bridal Dresses & Gowns
- Accessories
- Office Supplies
- Cleaning Supplies
- etc.

Each category tracks:
- Total products
- Active products
- Out of stock items
- Total inventory value

### **3. Units of Measurement**
Flexible unit system:
- Pieces (pcs)
- Bottles
- Kilograms (kg)
- Meters (m)
- Liters (L)
- Boxes
- Sets
- Custom units

**Features:**
- `allowsDecimals`: Some units (kg, L, m) support fractional quantities (0.5 kg)
- Others are whole numbers only (3 pieces, not 2.7 pieces)

---

## Stock Movement Types

Every inventory change is recorded as a **Stock Movement**. The system tracks:

### **Inbound Movements** (Increase Stock)
1. **Initial Stock** - Opening balance when product is first added
2. **Purchase** - New stock bought from suppliers
3. **Return** - Items returned to stock (unused from jobs)
4. **Adjustment** - Positive correction (found stock, miscount)

### **Outbound Movements** (Decrease Stock)
5. **Usage** - Consumed in service delivery (makeup for bride, photo printing)
6. **Damaged** - Broken or spoiled items
7. **Wasted** - Spilled, expired, or discarded
8. **Lost** - Missing items
9. **Expired** - Past expiration date
10. **Adjustment** - Negative correction (physical count mismatch)

### **Special Movements**
11. **Reversal** - Undo a previous movement (if recorded in error)

**Every movement records:**
- Product and quantity
- Date of movement
- Who recorded it (user)
- Reason/description
- Cost per unit (for valuation)
- Quantity before and after
- Link to source (booking, customer, employee)

---

## Complete Workflows

### **Workflow 1: Recording a Purchase**

**Actor:** Owner or Stock Manager

1. **Navigate to Stock Management → Purchases**
2. **Click "New Purchase"**
3. **Enter Purchase Details:**
   - Purchase date
   - Supplier/vendor reference
   - Payment method (Cash, Bank Transfer, Credit)
   - Notes

4. **Add Line Items:**
   - Select product (or create new)
   - Quantity purchased
   - Unit cost
   - Batch number (optional, for tracking)
   - Expiry date (optional, for perishables)

5. **System Actions:**
   - Validates sufficient data
   - Creates `StockMovement` entries (type: `purchase`)
   - Increases product quantities
   - Updates `purchasePrice` to latest cost
   - Records total purchase cost
   - Updates inventory valuation

6. **Result:**
   - Stock levels increase
   - Purchase appears in history
   - Notifications sent if low-stock items were restocked
   - Activity logged

**Example:**
```
Purchase #PUR-001 on 2026-11-15
- Foundation Makeup, 10 bottles @ 450 ETB = 4,500 ETB
- Lipstick Set, 5 sets @ 800 ETB = 4,000 ETB
Total: 8,500 ETB via Bank Transfer
```

---

### **Workflow 2: Employee Reports Usage**

**Actor:** Employee (Makeup Artist, Camera Man, etc.)

**Employee Portal:**
1. **Login to employee portal**
2. **Navigate to "Report Usage"**
3. **Select product used** (e.g., "Foundation Makeup")
4. **Enter quantity** (e.g., 2 bottles)
5. **Select reason:**
   - Used for wedding makeup
   - Used for photo shoot
   - Used for practice/training
   - Damaged during service
   - etc.

6. **Link to context:**
   - **Customer/Bride:** Search and select customer
   - **Booking:** Link to specific wedding booking
   - **Employee:** Auto-filled (self)

7. **Add notes** (optional details)

8. **Submit Report**

**System Actions:**
- Creates `StockUsage` record with status: `pending`
- **Does NOT decrease stock yet** (pending approval)
- Notifies owner/stock manager of pending usage
- Employee sees status: "Pending Review"

**Important:** Employees cannot see:
- Current stock levels
- Product prices
- Other employees' usage
- Inventory valuation

---

### **Workflow 3: Approving/Rejecting Usage**

**Actor:** Owner or Stock Manager

1. **Navigate to Stock Management → Usage**
2. **View Pending Reports**
3. **Review each usage:**
   - Product and quantity
   - Employee who used it
   - Reason (wedding makeup, photo shoot, etc.)
   - Customer/booking link
   - Date used

4. **Approve:**
   - Click "Approve"
   - System creates `StockMovement` (type: `usage`)
   - **Decreases product quantity**
   - Updates inventory value
   - Notifies employee: "Approved"
   - Activity logged

5. **Reject:**
   - Click "Reject"
   - Enter rejection reason
   - Usage marked rejected (no stock change)
   - Notifies employee with reason
   - Employee can resubmit with corrections

**Use Cases for Rejection:**
- Wrong product selected
- Quantity seems excessive
- Not linked to actual booking
- Duplicate submission
- Product wasn't actually used

---

### **Workflow 4: Direct Stock Adjustment**

**Actor:** Owner or Stock Manager

**When to Use:**
- Physical count doesn't match system
- Found missing items
- Need to correct data entry error
- Remove damaged items immediately

1. **Navigate to Products**
2. **Open specific product**
3. **Click "Stock Correction"**
4. **Choose adjustment type:**

   **A. Positive Adjustment** (Add stock)
   - Reason: "Found in storage room"
   - Quantity: +5
   
   **B. Negative Adjustment** (Remove stock)
   - Reason: "Physical count correction"
   - Quantity: -3
   
   **C. Physical Count** (Set exact quantity)
   - Counted: 12 pieces
   - System has: 15 pieces
   - Difference: -3 (creates adjustment)
   
   **D. Specific Reasons** (Damaged, Wasted, Lost, Expired)
   - Select reason
   - Enter quantity
   - Add details

5. **Submit**

**System Actions:**
- Creates `StockMovement` with selected type
- Adjusts product quantity
- Records who made the adjustment
- Activity logged with full audit trail

---

### **Workflow 5: Low Stock & Expiry Alerts**

**Automated System Process:**

#### **Low Stock Detection**
Every time stock changes:
1. System checks if `quantity <= lowStockThreshold`
2. If yes, creates alert notification
3. Owner and stock managers notified
4. Product shows in "Low Stock" report
5. Dashboard shows count of low-stock items

**Alert Example:**
> ⚠️ **Foundation Makeup** is running low
> Current: 2 bottles, Threshold: 5 bottles
> Last purchase: 2 weeks ago

#### **Out of Stock Detection**
When quantity reaches 0:
1. Product status becomes "Out of Stock"
2. High-priority alert created
3. Shows in dashboard prominently
4. Cannot be used in new services until restocked

#### **Expiry Alert**
System checks purchase batches daily:
1. If `expiryDate - today <= expiryAlertDays` (default: 30)
2. Creates expiry warning
3. Product flagged as "Expiring Soon"
4. Shows expiry date on product card

**Expired Items:**
1. If `expiryDate < today`
2. Alert: "Product Expired"
3. Owner should record as expired (removes from stock)

---

### **Workflow 6: Stock Taking (Physical Inventory Count)**

**Actor:** Owner or Stock Manager

**Monthly/Quarterly Process:**

1. **Generate Current Inventory Report**
   - Export list of all products
   - Current system quantities
   - Print for counting

2. **Physical Count**
   - Count actual items on shelves
   - Record counted quantities

3. **Compare and Adjust**
   - For each product with mismatch:
     - Open product details
     - Use "Physical Count Correction"
     - Enter actual counted quantity
     - System calculates difference
     - Add notes explaining variance

4. **Review Discrepancies**
   - Large variances flagged
   - Investigate missing items
   - Update procedures if needed

5. **Activity Log**
   - All corrections logged
   - Date and person who counted
   - Full audit trail maintained

---

## Stock Usage with Customer/Booking Context

### **Linking Usage to Weddings**

**Scenario:** Makeup artist prepares bride for wedding

1. **Employee reports usage:**
   - Product: "HD Foundation"
   - Quantity: 1 bottle
   - Reason: "Wedding makeup"
   - **Customer:** "Fatuma Ahmed" (search and select)
   - **Booking:** "BK-2026-0145" (wedding on Nov 15)
   - Notes: "Used for bridal makeup"

2. **Benefits:**
   - Track product consumption per customer
   - Calculate true service costs
   - Identify high-usage services
   - Customer usage history
   - Tie inventory to revenue

3. **Customer Usage Report:**
   - View any customer's profile
   - See all products used for them
   - Total value of products consumed
   - History of all services
   - Useful for:
     - Pricing adjustments
     - Package optimization
     - Customer service quality

**Example Customer Report:**
```
Customer: Fatuma Ahmed
Total Services: 3 bookings
Products Used:
  - HD Foundation: 2 bottles @ 450 ETB = 900 ETB
  - Lipstick Set: 1 set @ 800 ETB = 800 ETB
  - Eyeliner: 1 piece @ 200 ETB = 200 ETB
Total Product Cost: 1,900 ETB
```

---

## Reports & Analytics

### **Available Reports**

1. **Current Inventory**
   - All products with quantities
   - Current stock status
   - Total value

2. **Products by Category**
   - Grouped by category
   - Category totals
   - Out of stock by category

3. **Low Stock Report**
   - Products below threshold
   - Recommended reorder quantities

4. **Out of Stock Report**
   - Zero-quantity items
   - Priority restocking list

5. **Purchase History**
   - All purchases by date range
   - By product or category
   - Total spending
   - Supplier analysis

6. **Usage/Consumption Report**
   - Products consumed
   - By employee, customer, date
   - Service cost analysis

7. **Customer Usage Report**
   - Products used per customer
   - High-value customers
   - Service profitability

8. **Damaged & Wasted Report**
   - Lost inventory
   - Waste analysis
   - Cost of damages

9. **Stock Adjustments Report**
   - All manual corrections
   - Physical count variances
   - Audit trail

10. **Employee Usage Report**
    - Products used by each employee
    - Performance metrics
    - Training needs identification

11. **Expiring Products**
    - Items near expiry
    - Action needed

12. **Inventory Valuation**
    - Total inventory worth
    - By category
    - Month-over-month changes

**Export Options:**
- CSV download for Excel
- Print-friendly format
- Date range filtering
- Product/category filtering

---

## Stock History & Audit Trail

### **Complete Movement Log**

Every single change is recorded:

**History View Shows:**
- Date and time
- Movement type (purchase, usage, adjustment, etc.)
- Product name and category
- Quantity change (+10, -5, etc.)
- Quantity before → after
- Unit cost
- Who recorded it
- Employee involved (if usage)
- Customer/booking link (if applicable)
- Description/notes
- Source reference

**Filtering Options:**
- By date range
- By product
- By category
- By movement type
- By employee
- By recorder (who entered it)
- By customer

**Use Cases:**
- Audit compliance
- Investigate discrepancies
- Track product lifecycle
- Performance analysis
- Trend identification

**Reversal Feature:**
- If movement recorded in error
- Can be reversed (creates opposite movement)
- Original stays visible (marked "Reversed")
- Reversal logged with reason
- Cannot reverse reversals (prevent loops)

---

## Technical Implementation

### **Frontend Architecture**

**Location:** `/frontend/components/features/admin/stock/`

**Components:**
- `StockManagementView.tsx` - Main container with tabs
- `OverviewTab.tsx` - Dashboard with alerts and summary
- `CategoriesTab.tsx` - Category and product management
- `PurchasesTab.tsx` - Purchase recording
- `UsageTab.tsx` - Usage approval and review
- `HistoryTab.tsx` - Movement log
- `ReportsTab.tsx` - Report generation

**State Management:**
- Uses custom hooks (`useStockMeta`)
- Real-time updates via API
- Local state for forms
- Optimistic UI updates

### **Backend Architecture**

**Controllers:**
- `/backend/app/Http/Controllers/Api/Admin/StockController.php`
  - Products, categories, units
  - Purchases, adjustments
  - Customer/booking lookups
  
- `/backend/app/Http/Controllers/Api/Admin/StockTransactionController.php`
  - Stock movements
  - Usage approval/rejection
  - Movement reversals

**Models:**
- `Product` - Inventory items
- `ProductCategory` - Product groupings
- `StockUnit` - Units of measurement
- `StockMovement` - Every inventory change
- `StockPurchaseItem` - Purchase line items
- `StockUsage` - Employee usage reports
- `StockUsageReason` - Predefined reasons

**Services:**
- `StockService` - Business logic, validations
- `StockReports` - Report generation
- `ActivityLogger` - Audit trail

### **Database Schema**

**Key Tables:**
- `products` - Product master data
- `product_categories` - Categories
- `stock_units` - Units of measurement
- `stock_movements` - All inventory changes
- `stock_purchases` - Purchase headers
- `stock_purchase_items` - Purchase line items
- `stock_usages` - Employee usage submissions
- `stock_usage_reasons` - Reason templates
- `stock_alerts` - Automated alerts

**Relationships:**
- Product → Category (many-to-one)
- Product → Unit (many-to-one)
- Movement → Product (many-to-one)
- Movement → User (many-to-one, who recorded)
- Usage → Product (many-to-one)
- Usage → Employee (many-to-one)
- Usage → Customer (many-to-one, optional)
- Usage → Booking (many-to-one, optional)

---

## Stock Settings

### **Configurable Parameters**

**Low Stock Threshold (Global):**
- Default level for all products
- Example: 5 units
- Individual products can override

**Expiry Alert Days:**
- Warning period before expiration
- Default: 30 days
- Alerts start when item is within this range

**Usage Approval Workflow:**
- Enabled/Disabled
- If disabled, usage auto-approved
- Recommended: Keep enabled for accountability

---

## Security & Permissions

### **Access Control**

**Owner:**
- ✅ Full access to everything
- ✅ Delete products/categories
- ✅ Modify settings
- ✅ View all financial data

**Stock Manager:**
- ✅ Full stock operations
- ✅ Approve usage
- ✅ Record purchases
- ✅ Generate reports
- ❌ Cannot modify settings
- ❌ Cannot delete products

**Employees:**
- ✅ Report own usage
- ✅ View own history
- ❌ No stock levels visible
- ❌ No pricing visible
- ❌ Cannot approve usage
- ❌ Cannot record purchases

**Staff (Camera Man, etc.):**
- Access via employee portal
- Cannot access admin dashboard
- Mobile-friendly usage reporting

---

## Best Practices

### **1. Regular Stock Taking**
- Monthly physical counts
- Compare with system quantities
- Adjust discrepancies immediately
- Document reasons for large variances

### **2. Purchase Documentation**
- Always record supplier reference
- Note batch numbers for perishables
- Enter expiry dates
- Keep receipts linked to system entries

### **3. Usage Approval**
- Review daily
- Approve quickly for employee morale
- Investigate unusual quantities
- Reject with clear feedback

### **4. Alert Management**
- Check low-stock alerts weekly
- Plan purchases proactively
- Remove expired items promptly
- Update thresholds based on usage

### **5. Category Organization**
- Keep categories logical
- Not too many (hard to navigate)
- Not too few (hard to find products)
- Use clear, descriptive names

### **6. Product Naming**
- Include brand if relevant
- Specify size/variant (500ml, 1kg, etc.)
- Avoid abbreviations
- Consistent naming convention

### **7. Reporting**
- Generate monthly inventory reports
- Review usage trends
- Identify high-cost items
- Optimize purchasing based on data

---

## Integration with Other Systems

### **Booking System Integration**
- Link stock usage to wedding bookings
- Track service costs automatically
- Calculate true profit per booking
- Customer product history

### **Employee Management Integration**
- Usage tied to employee records
- Performance tracking
- Training needs identification
- Accountability

### **Finance Integration**
- Purchase costs tracked
- Inventory valuation updated
- Product consumption costs
- P&L impact visible

### **Activity Log Integration**
- All stock changes logged
- Full audit trail
- Compliance documentation
- Dispute resolution

---

## Future Enhancements

**Potential Features:**
- [ ] Barcode scanning for quick entry
- [ ] Automatic reorder points
- [ ] Supplier management module
- [ ] Multi-location inventory
- [ ] Mobile app for stock taking
- [ ] Photo attachments for products
- [ ] Seasonal demand forecasting
- [ ] Cost trend analysis
- [ ] Supplier performance tracking
- [ ] Product substitution suggestions

---

## Troubleshooting

### **Stock Level Mismatch**
**Problem:** System quantity doesn't match physical count

**Solution:**
1. Check recent movements in history
2. Look for unapproved usage reports
3. Verify last purchase was recorded correctly
4. Use physical count correction
5. Document the adjustment reason

### **Low Stock Alerts Not Working**
**Problem:** No alerts for low items

**Solution:**
1. Check Settings → Low Stock Threshold
2. Verify product has threshold set
3. Ensure stock level is actually low
4. Check alert settings for user

### **Employee Can't Submit Usage**
**Problem:** Usage form not working

**Solution:**
1. Verify employee is active
2. Check employee role assignment
3. Ensure product exists and is active
4. Verify network connection
5. Check browser console for errors

### **Purchase Not Increasing Stock**
**Problem:** Recorded purchase but stock unchanged

**Solution:**
1. Check if purchase was saved successfully
2. Look in movement history for purchase entry
3. Verify correct product was selected
4. Check for error messages in activity log
5. Reload page and check again

---

## Support & Documentation

**Related Documentation:**
- [Role-Based Access Control](./ROLE_BASED_ACCESS_CONTROL.md)
- [Employee Management Guide](./EMPLOYEE_MANAGEMENT.md)
- [Activity Log Reference](./ACTIVITY_LOG.md)
- [API Documentation](./API_REFERENCE.md)

**Code Locations:**
- Backend: `/backend/app/Http/Controllers/Api/Admin/Stock*.php`
- Frontend: `/frontend/components/features/admin/stock/`
- Models: `/backend/app/Models/`
- Tests: `/backend/tests/Feature/StockTest.php`

---

## Summary

The Stock Management System provides **complete inventory control** with:

✅ **Real-time tracking** of every product
✅ **Automated alerts** for low stock and expiring items
✅ **Employee usage workflow** with approval process
✅ **Customer-linked consumption** for service costing
✅ **Comprehensive reports** for analysis
✅ **Full audit trail** for compliance
✅ **Multi-role access** for security
✅ **Integration** with bookings and finance

The system ensures **accountability**, **accuracy**, and **visibility** across all inventory operations, from purchase to consumption.
