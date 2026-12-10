import { hasStudentBarcodeSheetPermission } from './config/rbacPages';
import { DispatchInquiryPage } from './pages/common/DispatchInquiryPage';
import { BookFromCenterPage } from './pages/admin/BookFromCenterPage';
import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LoginPage } from './pages/LoginPage';

// Admin Pages
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { ExcelUploadPage } from './pages/admin/ExcelUploadPage';
import { ImportHistoryPage } from './pages/admin/ImportHistoryPage';
import { AllOrdersPage } from './pages/admin/AllOrdersPage';
import { DispatchHistoryPage } from './pages/admin/DispatchHistoryPage';
import { FailedAttemptsPage } from './pages/admin/FailedAttemptsPage';
import { BookSummaryPage } from './pages/admin/BookSummaryPage';
import { EmployeesPage } from './pages/admin/EmployeesPage';
import { ReportsPage } from './pages/admin/ReportsPage';
import { AuditLogsPage } from './pages/admin/AuditLogsPage';
import { RbacPage } from './pages/admin/RbacPage';
import { PasswordUpdatePage } from './pages/admin/PasswordUpdatePage';
import { SecurityPage } from './pages/admin/SecurityPage';
import { BarcodeSheetPage } from './pages/BarcodeSheetPage';
import { BarcodeCatalogPage } from './pages/BarcodeCatalogPage';
import { DamagePage } from './pages/stock/DamagePage';
import { InvertStockPage } from './pages/stock/InvertStockPage';
import { AvailableStockPage } from './pages/stock/AvailableStockPage';
import { PendingStockPage } from './pages/stock/PendingStockPage';

// Common Pages
import { OutgoingOrdersPage } from './pages/common/OutgoingOrdersPage';
import { OutgoingOrdersPage2 } from './pages/common/OutgoingOrdersPage2';
import { PreparationPage } from './pages/preparation/PreparationPage';
import { OrderDetailPage } from './pages/common/OrderDetailPage';
import { MobileScannerPage } from './pages/MobileScannerPage';
import { RegisterPage } from './pages/RegisterPage';
import { AccessDeniedPage } from './pages/common/AccessDeniedPage';

// Employee Pages
import { EmployeeDashboardPage } from './pages/employee/EmployeeDashboardPage';
import { EmployeeMyHistoryPage } from './pages/employee/EmployeeMyHistoryPage';

// Route Guards
const ProtectedRoute: React.FC<{
  allowedRoles: ('ADMIN' | 'EMPLOYEE')[];
  children: React.ReactNode;
}> = ({ allowedRoles, children }) => {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="w-8 h-8 border-4 border-slate-300 border-t-slate-800 rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <Navigate
        to={user.role === 'ADMIN' ? '/admin/dashboard' : '/employee/dashboard'}
        replace
      />
    );
  }

  return <>{children}</>;
};

// Employee RBAC Page-Level Guard
const EmployeePageGuard: React.FC<{
  pageId: string;
  pageName: string;
  children: React.ReactNode;
}> = ({ pageId, pageName, children }) => {
  const { user, isAdmin } = useAuth();
  const [params] = useSearchParams();

  if (isAdmin) {
    return <>{children}</>;
  }

  if (user?.accessStatus === 'PENDING') {
    return (
      <AccessDeniedPage
        pageName={pageName}
        customMessage="Your employee registration is pending Administrator approval. Protected dispatch modules will unlock once your access permissions are assigned."
      />
    );
  }

  if (user?.accessStatus === 'RESTRICTED') {
    return (
      <AccessDeniedPage
        pageName={pageName}
        customMessage="Your account access has been restricted by an administrator. Please contact management."
      />
    );
  }

  const permissions = user?.permissions || [];
  const hasPermission =
    permissions.includes(pageId) ||
    (pageId === 'barcode_sheet_2' && (
      hasStudentBarcodeSheetPermission(permissions) ||
      (/^[a-f0-9]{24}$/i.test(params.get('batchId') || '') && permissions.includes('import_history'))
    )) ||
    (pageId === 'dispatch_entry' && permissions.includes('outgoing_orders_2'));
  if (!hasPermission) {
    return <AccessDeniedPage pageName={pageName} />;
  }

  return <>{children}</>;
};

function LegacyBarcodeSheetRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: '../barcode-sheet', search, hash }} replace />;
}

const RootRedirect: React.FC = () => {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return null;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={user.role === 'ADMIN' ? '/admin/dashboard' : '/employee/dashboard'} replace />;
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/access-denied" element={<AccessDeniedPage />} />
            <Route path="/mobile-scanner" element={<MobileScannerPage />} />
            <Route path="/" element={<RootRedirect />} />

            {/* Admin Routes */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <DashboardLayout />
                </ProtectedRoute>
              }
            >
              <Route path="dashboard" element={<AdminDashboardPage />} />
              <Route path="upload-excel" element={<ExcelUploadPage />} />
              <Route path="import-history" element={<ImportHistoryPage />} />
              <Route path="orders" element={<AllOrdersPage />} />
              <Route path="orders/:id" element={<OrderDetailPage />} />
              <Route path="outgoing-orders" element={<OutgoingOrdersPage2 />} />
              <Route path="outgoing-orders-2" element={<Navigate to="/admin/outgoing-orders" replace />} />
              <Route path="preparation" element={<PreparationPage />} />
              <Route path="invert" element={<InvertStockPage />} />
              <Route path="available-stock" element={<AvailableStockPage />} />
              <Route path="dispatch-inquiry" element={<DispatchInquiryPage />} />
              <Route path="book-from-center" element={<BookFromCenterPage />} />
              <Route path="damage" element={<DamagePage />} />
              <Route path="pending-stock" element={<PendingStockPage />} />
              <Route path="dispatch-history" element={<DispatchHistoryPage />} />
              <Route path="failed-attempts" element={<FailedAttemptsPage />} />
              <Route path="book-summary" element={<BookSummaryPage />} />
              <Route path="barcode-sheet" element={<BarcodeSheetPage />} />
              <Route path="barcode-sheet-2" element={<LegacyBarcodeSheetRedirect />} />
              <Route path="barcode-catalog" element={<BarcodeCatalogPage />} />
              <Route path="employees" element={<EmployeesPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="audit-logs" element={<AuditLogsPage />} />
              <Route path="rbac" element={<RbacPage />} />
              <Route path="security" element={<SecurityPage />} />
              <Route path="password-update" element={<PasswordUpdatePage />} />
            </Route>

            {/* Employee Routes with RBAC Page Guards */}
            <Route
              path="/employee"
              element={
                <ProtectedRoute allowedRoles={['EMPLOYEE']}>
                  <DashboardLayout />
                </ProtectedRoute>
              }
            >
              <Route
                path="dashboard"
                element={
                  <EmployeePageGuard pageId="dashboard" pageName="Dashboard">
                    <EmployeeDashboardPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="outgoing-orders"
                element={
                  <EmployeePageGuard pageId="dispatch_entry" pageName="Dispatch Entry (Outgoing Sheet)">
                    <OutgoingOrdersPage2 />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="outgoing-orders-2"
                element={<Navigate to="/employee/outgoing-orders" replace />}
              />
              <Route
                path="preparation"
                element={
                  <EmployeePageGuard pageId="preparation" pageName="Preparation (तैयारी)">
                    <PreparationPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="invert"
                element={
                  <EmployeePageGuard pageId="stock_inward" pageName="Stock Inward">
                    <InvertStockPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="available-stock"
                element={
                  <EmployeePageGuard pageId="available_stock" pageName="Available Stock">
                    <AvailableStockPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="pending-stock"
                element={
                  <EmployeePageGuard pageId="pending_stock" pageName="Pending Book Stock">
                    <PendingStockPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="barcode-sheet"
                element={
                  <EmployeePageGuard pageId="barcode_sheet_2" pageName="Student Barcode Sheet">
                    <BarcodeSheetPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="barcode-catalog"
                element={
                  <EmployeePageGuard pageId="barcode_catalog" pageName="Barcode Directory">
                    <BarcodeCatalogPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="dispatch-inquiry"
                element={
                  <EmployeePageGuard pageId="dispatch_inquiry" pageName="Dispatch Inquiry">
                    <DispatchInquiryPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="book-from-center"
                element={
                  <EmployeePageGuard pageId="book_from_center" pageName="Book from Center">
                    <BookFromCenterPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="damage"
                element={
                  <EmployeePageGuard pageId="damage" pageName="Damage">
                    <DamagePage />
                  </EmployeePageGuard>
                }
              />
              <Route path="barcode-sheet-2" element={<LegacyBarcodeSheetRedirect />} />
              <Route
                path="import-history"
                element={
                  <EmployeePageGuard pageId="import_history" pageName="Import History">
                    <ImportHistoryPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="dispatch-history"
                element={
                  <EmployeePageGuard pageId="dispatch_history" pageName="Dispatch History">
                    <DispatchHistoryPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="orders"
                element={
                  <EmployeePageGuard pageId="all_orders" pageName="All Orders Management">
                    <AllOrdersPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="book-summary"
                element={
                  <EmployeePageGuard pageId="book_summary" pageName="Book Summary">
                    <BookSummaryPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="failed-attempts"
                element={
                  <EmployeePageGuard pageId="tracking" pageName="Tracking & Failed Attempts">
                    <FailedAttemptsPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="upload-excel"
                element={
                  <EmployeePageGuard pageId="import_excel" pageName="Excel Import Orders">
                    <ExcelUploadPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="reports"
                element={
                  <EmployeePageGuard pageId="reports" pageName="Reports & Analytics">
                    <ReportsPage />
                  </EmployeePageGuard>
                }
              />
              <Route
                path="audit-logs"
                element={
                  <EmployeePageGuard pageId="audit_logs" pageName="Audit Logs">
                    <AuditLogsPage />
                  </EmployeePageGuard>
                }
              />
              <Route path="orders/:id" element={<OrderDetailPage />} />
              <Route
                path="my-history"
                element={
                  <EmployeePageGuard pageId="dispatch_list" pageName="My Dispatch History">
                    <EmployeeMyHistoryPage />
                  </EmployeePageGuard>
                }
              />
            </Route>

            {/* Catch-all */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
};


export default App;
