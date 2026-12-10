import React, { useState } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { DISPATCH_SYSTEM_PAGES, RBAC_CATEGORIES, hasStudentBarcodeSheetPermission } from '../config/rbacPages';
import { useAuth } from '../context/AuthContext';
import {
  LayoutDashboard,
  Upload,
  History,
  Boxes,
  Truck,
  BookOpen,
  Users,
  FileBarChart2,
  ShieldAlert,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  FileCheck2,
  Clock,
  UserCheck,
  ScanLine,
  PackagePlus,
  PackageX,
  Barcode,
  PackageCheck,
  Lock,
  Search,
  ChevronDown,
} from 'lucide-react';

export const DashboardLayout: React.FC = () => {
  const { user, logout, isAdmin, isEmployee } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openCategory, setOpenCategory] = useState<(typeof RBAC_CATEGORIES)[number] | null>(null);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const adminNavItems = [
    { label: 'Dashboard', path: '/admin/dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },
    { label: 'Upload Excel', path: '/admin/upload-excel', icon: <Upload className="w-5 h-5" /> },
    { label: 'Import History', path: '/admin/import-history', icon: <History className="w-5 h-5" /> },
    { label: 'All Orders', path: '/admin/orders', icon: <Boxes className="w-5 h-5" /> },
    { label: 'Outgoing Sheet', path: '/admin/outgoing-orders', icon: <Truck className="w-5 h-5" /> },
    { label: 'Dispatch Inquiry', path: '/admin/dispatch-inquiry', icon: <Search className="w-5 h-5" /> },
    { label: 'Book from Center', path: '/admin/book-from-center', icon: <BookOpen className="w-5 h-5" /> },
    { label: 'Preparation (तैयारी)', path: '/admin/preparation', icon: <PackageCheck className="w-5 h-5" /> },
    { label: 'Stock Inward', path: '/admin/invert', icon: <PackagePlus className="w-5 h-5" /> },
    { label: 'Damage', path: '/admin/damage', icon: <PackageX className="w-5 h-5" /> },
    { label: 'Available Stock', path: '/admin/available-stock', icon: <Boxes className="w-5 h-5" /> },
    { label: 'Pending Book Stock', path: '/admin/pending-stock', icon: <Clock className="w-5 h-5" /> },
    { label: 'Student Barcode Sheet', path: '/admin/barcode-sheet', icon: <ScanLine className="w-5 h-5" /> },
    { label: 'Barcode Directory (बारकोड सूची)', path: '/admin/barcode-catalog', icon: <Barcode className="w-5 h-5" /> },
    { label: 'Dispatch History', path: '/admin/dispatch-history', icon: <FileCheck2 className="w-5 h-5" /> },
    { label: 'Book Summary', path: '/admin/book-summary', icon: <BookOpen className="w-5 h-5" /> },
    { label: 'Employees', path: '/admin/employees', icon: <Users className="w-5 h-5" /> },
    { label: 'Reports', path: '/admin/reports', icon: <FileBarChart2 className="w-5 h-5" /> },
    { label: 'Audit Logs', path: '/admin/audit-logs', icon: <ShieldAlert className="w-5 h-5" /> },
    { label: 'RBAC (Role-Based Access Control)', path: '/admin/rbac', icon: <ShieldCheck className="w-5 h-5 text-red-400" /> },
    { label: 'Password Update', path: '/admin/password-update', icon: <Lock className="w-5 h-5" /> },
    { label: 'Security', path: '/admin/security', icon: <Lock className="w-5 h-5 text-red-400" /> },
  ];

  const allEmployeeNavItems = [
    { id: 'dashboard', label: 'Dashboard', path: '/employee/dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'dispatch_entry', label: 'Outgoing Sheet', path: '/employee/outgoing-orders', icon: <Truck className="w-5 h-5" /> },
    { id: 'preparation', label: 'Preparation (तैयारी)', path: '/employee/preparation', icon: <PackageCheck className="w-5 h-5" /> },
    { id: 'barcode_sheet_2', label: 'Student Barcode Sheet', path: '/employee/barcode-sheet', icon: <ScanLine className="w-5 h-5" /> },
    { id: 'barcode_catalog', label: 'Barcode Directory (बारकोड सूची)', path: '/employee/barcode-catalog', icon: <Barcode className="w-5 h-5" /> },
    { id: 'stock_inward', label: 'Stock Inward', path: '/employee/invert', icon: <PackagePlus className="w-5 h-5" /> },
    { id: 'available_stock', label: 'Available Stock', path: '/employee/available-stock', icon: <Boxes className="w-5 h-5" /> },
    { id: 'pending_stock', label: 'Pending Book Stock', path: '/employee/pending-stock', icon: <Clock className="w-5 h-5" /> },
    { id: 'dispatch_list', label: 'My Dispatch History', path: '/employee/my-history', icon: <Clock className="w-5 h-5" /> },
    { id: 'dispatch_inquiry', label: 'Dispatch Inquiry', path: '/employee/dispatch-inquiry', icon: <Search className="w-5 h-5" /> },
    { id: 'book_from_center', label: 'Book from Center', path: '/employee/book-from-center', icon: <BookOpen className="w-5 h-5" /> },
    { id: 'damage', label: 'Damage', path: '/employee/damage', icon: <PackageX className="w-5 h-5" /> },
    { id: 'import_history', label: 'Import History', path: '/employee/import-history', icon: <History className="w-5 h-5" /> },
    { id: 'dispatch_history', label: 'Dispatch History', path: '/employee/dispatch-history', icon: <FileCheck2 className="w-5 h-5" /> },
    { id: 'all_orders', label: 'All Orders Management', path: '/employee/orders', icon: <Boxes className="w-5 h-5" /> },
    { id: 'book_summary', label: 'Book Summary', path: '/employee/book-summary', icon: <BookOpen className="w-5 h-5" /> },
    { id: 'tracking', label: 'Tracking & Failed Attempts', path: '/employee/failed-attempts', icon: <ScanLine className="w-5 h-5" /> },
    { id: 'import_excel', label: 'Excel Import Orders', path: '/employee/upload-excel', icon: <Upload className="w-5 h-5" /> },
    { id: 'reports', label: 'Reports & Analytics', path: '/employee/reports', icon: <FileBarChart2 className="w-5 h-5" /> },
    { id: 'audit_logs', label: 'Audit Logs', path: '/employee/audit-logs', icon: <ShieldAlert className="w-5 h-5" /> },
  ];

  const isPending = !isAdmin && user?.accessStatus === 'PENDING';
  const isRestricted = !isAdmin && user?.accessStatus === 'RESTRICTED';
  const userPerms = user?.permissions || [];

  // Filter employee navigation items based on assigned permissions
  const filteredEmployeeNavItems = isPending || isRestricted
    ? []
    : allEmployeeNavItems.filter((item) => {
        if (item.id === 'dispatch_entry') {
          return userPerms.includes('dispatch_entry') || userPerms.includes('outgoing_orders_2');
        }
        if (item.id === 'barcode_sheet_2') return hasStudentBarcodeSheetPermission(userPerms);
        return userPerms.includes(item.id);
      });

  const navItems = isAdmin ? adminNavItems : filteredEmployeeNavItems;
  const pathKey = isAdmin ? 'adminPath' : 'employeePath';
  const dashboardPath = DISPATCH_SYSTEM_PAGES.find((page) => page.id === 'dashboard')?.[pathKey];
  const dashboardItem = navItems.find((item) => item.path === dashboardPath);
  const groupedNavItems = RBAC_CATEGORIES.map((category) => {
    const paths = [...new Set(DISPATCH_SYSTEM_PAGES
      .filter((page) => page.id !== 'dashboard' && page.category === category)
      .map((page) => page[pathKey]))];
    const items = paths.flatMap((path) => navItems.filter((item) => item.path === path));
    if (isAdmin && category === 'Administration') {
      items.push(...navItems.filter((item) => !DISPATCH_SYSTEM_PAGES.some((page) => page.adminPath === item.path)));
    }
    return { category, items };
  }).filter(({ items }) => items.length > 0);


  const renderNavLink = (item: (typeof navItems)[number]) => (
    <NavLink
      to={item.path}
      onClick={() => setMobileMenuOpen(false)}
      className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-all ${
        isActive
          ? 'bg-red-600 font-semibold text-white shadow-xs'
          : 'text-slate-400 hover:bg-slate-800/70 hover:text-white'
      }`}
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{item.icon}</span>
      <span className="truncate">{item.label}</span>
    </NavLink>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Mobile Header */}
      <header className="md:hidden bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-2.5">
          <div className="bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-center">
            <img src="/fast_logo.png" alt="FAST Education" className="h-9 w-auto max-w-[170px] object-contain" />
          </div>
        </div>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
        >
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </header>

      {/* Sidebar for Desktop & Mobile Overlay */}
      <aside
        className={`fixed md:sticky top-0 left-0 z-50 h-screen w-64 bg-slate-900 text-slate-300 flex flex-col justify-between transition-transform duration-200 ease-in-out md:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Logo / Header */}
          <div className="shrink-0 px-4 py-4 border-b border-slate-800 flex items-center justify-between">
            <div className="w-full flex items-center justify-between">
              <div className="w-full bg-white rounded-xl px-3 py-2.5 shadow-lg border border-slate-700/80 flex items-center justify-center">
                <img
                  src="/fast_logo.png"
                  alt="FAST - First Attempt Success Tutorials"
                  className="h-11 sm:h-12 w-auto max-w-[210px] object-contain"
                />
              </div>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden text-slate-400 hover:text-white ml-2 p-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* User Profile Pill in Sidebar */}
          <div className="shrink-0 px-3 py-2.5 mx-3 my-2.5 rounded-xl bg-slate-800/90 border border-slate-700/70 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-red-600/20 text-red-400 flex items-center justify-center font-semibold text-sm shrink-0">
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="overflow-hidden min-w-0">
              <p className="text-xs font-bold text-white truncate">{user?.name || 'User'}</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span
                  className={`text-[9px] font-bold px-1.5 py-0.2 rounded uppercase ${
                    isAdmin
                      ? 'bg-red-500/25 text-red-300'
                      : isPending
                      ? 'bg-amber-500/25 text-amber-300'
                      : isRestricted
                      ? 'bg-rose-500/25 text-rose-300'
                      : 'bg-emerald-500/25 text-emerald-300'
                  }`}
                >
                  {isAdmin ? 'ADMIN' : user?.accessStatus || user?.role}
                </span>
                <span className="text-[10px] text-slate-400 truncate">{user?.email}</span>
              </div>
            </div>
          </div>

          {/* Navigation Links */}
          <nav aria-label="Sidebar navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
            {isPending ? (
              <div className="p-3 bg-amber-950/40 border border-amber-800/60 rounded-xl text-center space-y-2 my-2">
                <Clock className="w-5 h-5 text-amber-400 mx-auto animate-pulse" />
                <p className="text-xs font-bold text-amber-300">Pending Approval</p>
                <p className="text-[11px] text-amber-200/80 leading-relaxed">
                  Awaiting Administrator authorization and module assignment.
                </p>
              </div>
            ) : isRestricted ? (
              <div className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-xl text-center space-y-2 my-2">
                <ShieldAlert className="w-5 h-5 text-rose-400 mx-auto" />
                <p className="text-xs font-bold text-rose-300">Access Restricted</p>
                <p className="text-[11px] text-rose-200/80 leading-relaxed">
                  Account access is currently suspended. Please contact Administrator.
                </p>
              </div>
            ) : navItems.length === 0 ? (
              <div className="p-3 bg-slate-800/50 border border-slate-700 rounded-xl text-center my-2">
                <p className="text-xs text-slate-400">No pages currently assigned.</p>
              </div>
            ) : (
              <>
                {dashboardItem && renderNavLink(dashboardItem)}
                {groupedNavItems.map(({ category, items }, index) => {
                  const expanded = openCategory === category;
                  const panelId = `sidebar-category-${index}`;
                  return (
                    <section key={category} aria-label={category}>
                      <h2>
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={panelId}
                          onClick={() => setOpenCategory((current) => current === category ? null : category)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-300 hover:bg-slate-800 hover:text-white"
                        >
                          {category}
                          <ChevronDown size={14} aria-hidden="true" className={`shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                        </button>
                      </h2>
                      <ul id={panelId} hidden={!expanded} className="ml-3 mt-1 space-y-0.5 border-l border-slate-700/70 pl-2">
                        {items.map((item) => (
                          <li key={item.path}>
                            {renderNavLink(item)}
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </>
            )}
          </nav>
        </div>

        {/* Logout Bottom Button */}
        <div className="shrink-0 border-t border-slate-800 p-4">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-rose-400 hover:bg-rose-950/30 hover:text-rose-300 transition-colors"
          >
            <LogOut className="w-5 h-5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Container */}
      <main className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Desktop Top Navbar */}
        <div className="hidden md:flex h-16 bg-white border-b border-slate-200 px-8 items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <span className="font-semibold text-slate-800 capitalize">
              {location.pathname.split('/')[2] === 'barcode-sheet'
                ? 'Student Barcode Sheet'
                : location.pathname.split('/')[2]?.replace('-', ' ') || 'Dashboard'}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span className="text-xs text-slate-400 font-medium">Timezone: Asia/Kolkata (IST)</span>
            <div className="h-4 w-px bg-slate-200" />
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-semibold text-slate-700">{user?.name}</span>
              <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-mono">
                {user?.role}
              </span>
            </div>
          </div>
        </div>

        {/* Page Inner Container */}
        <div className="p-4 sm:p-6 lg:p-8 flex-1">
          <Outlet />
        </div>
      </main>
    </div>
  );
};
