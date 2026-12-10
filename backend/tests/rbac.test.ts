import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import app from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/db';
import { User, RbacAuditLog } from '../src/models';

describe('RBAC (Role-Based Access Control) Integration Tests', () => {
  let adminToken = '';
  let employeeToken = '';
  let testEmployeeId = '';
  const testEmail = `test.employee.${Date.now()}@example.com`;
  const testEmpCode = `EMP-TEST-${Math.floor(Math.random() * 9000 + 1000)}`;

  beforeAll(async () => {
    await connectDatabase();

    // Login as Admin
    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'Admin@123' });

    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.data.token;
  });

  afterAll(async () => {
    // Cleanup created test user and audit logs
    if (testEmployeeId) {
      await User.findByIdAndDelete(testEmployeeId);
      await RbacAuditLog.deleteMany({ targetUserId: testEmployeeId });
    }
    await disconnectDatabase();
  });

  describe('1. Employee Registration Workflow', () => {
    it('should successfully register a new employee with Pending Access status by default', async () => {
      const res = await request(app)
        .post('/api/rbac/register')
        .send({
          name: 'Vikram Malhotra',
          employeeId: testEmpCode,
          email: testEmail,
          mobileNumber: '9876543210',
          department: 'Dispatch & Outgoing',
          designation: 'Dispatch Executive',
          password: 'Password@123',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Vikram Malhotra');
      expect(res.body.data.employeeId).toBe(testEmpCode);
      expect(res.body.data.role).toBe('EMPLOYEE');
      expect(res.body.data.accessStatus).toBe('PENDING');
      expect(res.body.data.permissions).toEqual([]);

      testEmployeeId = res.body.data.id;

      // Verify audit log created
      const auditEntry = await RbacAuditLog.findOne({ targetUserId: testEmployeeId });
      expect(auditEntry).toBeDefined();
      expect(auditEntry?.action).toBe('EMPLOYEE_REGISTERED');
      expect(auditEntry?.newStatus).toBe('PENDING');
    });

    it('should reject duplicate email during registration', async () => {
      const res = await request(app)
        .post('/api/rbac/register')
        .send({
          name: 'Another User',
          employeeId: `EMP-DIFF-${Math.floor(Math.random() * 8000 + 1000)}`,
          email: testEmail,
          mobileNumber: '9123456780',
          department: 'Warehouse & Inventory',
          designation: 'Supervisor',
          password: 'Password@123',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('EMAIL_EXISTS');
    });

    it('should successfully register an employee with only 3 fields (name, email, password)', async () => {
      const minimalEmail = `minimal.${Date.now()}@example.com`;
      const res = await request(app)
        .post('/api/rbac/register')
        .send({
          name: 'Priya Sharma',
          email: minimalEmail,
          password: 'Password@123',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Priya Sharma');
      expect(res.body.data.email).toBe(minimalEmail);
      expect(res.body.data.employeeId).toBeDefined();
      expect(res.body.data.accessStatus).toBe('PENDING');

      // Cleanup
      await User.findByIdAndDelete(res.body.data.id);
      await RbacAuditLog.deleteMany({ targetUserId: res.body.data.id });
    });

    it('newly registered employee should have PENDING access and empty permissions on login', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: testEmail, password: 'Password@123' });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.user.accessStatus).toBe('PENDING');
      expect(loginRes.body.data.user.permissions).toEqual([]);
      employeeToken = loginRes.body.data.token;
    });

    it('should block pending employee from protected dispatch operations with 403', async () => {
      const res = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({ orderItemId: 'some-id', enteredBookCode: 'SOME-CODE' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ACCESS_PENDING_APPROVAL');
    });
  });

  describe('2. Admin Employee Access Management & Page-Level RBAC', () => {
    it('admin should be able to view registered employees list including pending employee', async () => {
      const res = await request(app)
        .get('/api/rbac/employees')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const found = res.body.data.find((e: any) => e.id === testEmployeeId);
      expect(found).toBeDefined();
      expect(found.accessStatus).toBe('PENDING');
      expect(found.permissions).toEqual([]);
    });

    it('admin can search employees by employee ID or name', async () => {
      const res = await request(app)
        .get(`/api/rbac/employees?search=${testEmpCode}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data[0].employeeId).toBe(testEmpCode);
    });

    it('admin can filter employees by department and access status', async () => {
      const res = await request(app)
        .get('/api/rbac/employees?department=Dispatch%20%26%20Outgoing&status=PENDING')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const match = res.body.data.find((e: any) => e.id === testEmployeeId);
      expect(match).toBeDefined();
    });

    it('non-admin employee cannot access admin RBAC employee list', async () => {
      const res = await request(app)
        .get('/api/rbac/employees')
        .set('Authorization', `Bearer ${employeeToken}`);

      expect(res.status).toBe(403);
    });

    it('admin should be able to grant page permissions and activate employee', async () => {
      const pagesToGrant = ['dashboard', 'dispatch_entry', 'available_stock'];
      const res = await request(app)
        .put(`/api/rbac/employees/${testEmployeeId}/permissions`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          permissions: pagesToGrant,
          accessStatus: 'ACTIVE',
          remarks: 'Approved for morning dispatch team',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.permissions).toEqual(pagesToGrant);
      expect(res.body.data.accessStatus).toBe('ACTIVE');

      // Verify in DB
      const updatedUser = await User.findById(testEmployeeId);
      expect(updatedUser?.accessStatus).toBe('ACTIVE');
      expect(updatedUser?.permissions).toEqual(pagesToGrant);

      // Verify RBAC audit log entry
      const log = await RbacAuditLog.findOne({
        targetUserId: testEmployeeId,
        action: 'PERMISSIONS_UPDATED',
      }).sort({ createdAt: -1 });
      expect(log).toBeDefined();
      expect(log?.previousStatus).toBe('PENDING');
      expect(log?.newStatus).toBe('ACTIVE');
      expect(log?.newPermissions).toEqual(pagesToGrant);
      expect(log?.remarks).toBe('Approved for morning dispatch team');
    });

    it('employee /auth/me should reflect newly granted permissions immediately', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${employeeToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.accessStatus).toBe('ACTIVE');
      expect(res.body.data.permissions).toEqual(['dashboard', 'dispatch_entry', 'available_stock']);
    });

    it('enforces the newly assignable pages and limits import-history barcodes to a batch', async () => {
      const employeeAuth = `Bearer ${employeeToken}`;
      const adminAuth = `Bearer ${adminToken}`;
      const endpoints = ['/api/center-dispatches', '/api/stock/damage', '/api/imports'];
      for (const endpoint of endpoints) {
        const response = await request(app).get(endpoint).set('Authorization', employeeAuth);
        expect(response.status).toBe(403);
        expect(response.body.code).toBe('PAGE_ACCESS_DENIED');
      }
      const dispatchEndpoint = `/api/center-dispatches/${randomUUID()}`;
      const deniedDetails = await request(app).get(dispatchEndpoint).set('Authorization', employeeAuth);
      const deniedEdit = await request(app).put(dispatchEndpoint).set('Authorization', employeeAuth).send({});
      expect(deniedDetails.body.code).toBe('PAGE_ACCESS_DENIED');
      expect(deniedEdit.body.code).toBe('PAGE_ACCESS_DENIED');

      const grant = await request(app)
        .put(`/api/rbac/employees/${testEmployeeId}/permissions`)
        .set('Authorization', adminAuth)
        .send({ permissions: ['book_from_center', 'damage', 'import_history'], accessStatus: 'ACTIVE' });
      expect(grant.status).toBe(200);

      for (const endpoint of endpoints) {
        const response = await request(app).get(endpoint).set('Authorization', employeeAuth);
        expect(response.status).toBe(200);
      }
      const allowedDetails = await request(app).get(dispatchEndpoint).set('Authorization', employeeAuth);
      expect(allowedDetails.status).toBe(404);
      expect(allowedDetails.body.code).toBe('DISPATCH_NOT_FOUND');
      const allowedEdit = await request(app).put(dispatchEndpoint).set('Authorization', employeeAuth).send({});
      expect(allowedEdit.status).toBe(400);
      const unscoped = await request(app).get('/api/orders/barcode-sheet').set('Authorization', employeeAuth);
      expect(unscoped.status).toBe(403);
      const scoped = await request(app).get('/api/orders/barcode-sheet')
        .query({ batchId: testEmployeeId })
        .set('Authorization', employeeAuth);
      expect(scoped.status).toBe(200);
      expect(scoped.body.data).toEqual([]);

      const otherAdminPage = await request(app).get('/api/rbac/employees').set('Authorization', employeeAuth);
      expect(otherAdminPage.status).toBe(403);

      const emailEndpoint = '/api/orders/000000000000000000000001/resend-dispatch-email';
      const deniedEmail = await request(app).post(emailEndpoint).set('Authorization', employeeAuth);
      expect(deniedEmail.status).toBe(403);
      const grantInquiry = await request(app)
        .put(`/api/rbac/employees/${testEmployeeId}/permissions`)
        .set('Authorization', adminAuth)
        .send({ permissions: ['dispatch_inquiry'], accessStatus: 'ACTIVE' });
      expect(grantInquiry.status).toBe(200);
      const allowedEmail = await request(app).post(emailEndpoint).set('Authorization', employeeAuth);
      expect(allowedEmail.status).toBe(404);
      expect(allowedEmail.body.code).toBe('ORDER_NOT_FOUND');

      const grantBarcodeSheet = await request(app)
        .put(`/api/rbac/employees/${testEmployeeId}/permissions`)
        .set('Authorization', adminAuth)
        .send({ permissions: ['barcode_sheet_2'], accessStatus: 'ACTIVE' });
      expect(grantBarcodeSheet.status).toBe(200);
      const barcodeSheet = await request(app).get('/api/orders/barcode-sheet').set('Authorization', employeeAuth);
      expect(barcodeSheet.status).toBe(200);
    });

    it('employee cannot update own permissions (forbidden)', async () => {
      const res = await request(app)
        .put(`/api/rbac/employees/${testEmployeeId}/permissions`)
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          permissions: ['dashboard', 'rbac', 'all_orders'],
        });

      expect(res.status).toBe(403);
    });

    it('admin can revoke permissions or set status to RESTRICTED', async () => {
      const res = await request(app)
        .patch(`/api/rbac/employees/${testEmployeeId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          accessStatus: 'RESTRICTED',
          remarks: 'Temporary suspension',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.accessStatus).toBe('RESTRICTED');

      // Check restricted employee is blocked from operations
      const blockedRes = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({ orderItemId: 'some-id', enteredBookCode: 'SOME-CODE' });

      expect(blockedRes.status).toBe(403);
      expect(['ACCESS_RESTRICTED', 'ACCOUNT_DEACTIVATED']).toContain(blockedRes.body.code);
    });

    it('admin can view complete RBAC access audit logs', async () => {
      const res = await request(app)
        .get(`/api/rbac/logs?search=${testEmpCode}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.logs.length).toBeGreaterThanOrEqual(2);
    });

    it('system pages catalog exposes the newly assignable employee routes', async () => {
      const res = await request(app)
        .get('/api/rbac/pages')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).not.toContainEqual(expect.objectContaining({ id: 'barcode_sheet' }));
      expect(res.body.data).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'book_from_center', employeePath: '/employee/book-from-center' }),
        expect.objectContaining({ id: 'damage', employeePath: '/employee/damage' }),
        expect.objectContaining({ id: 'barcode_sheet_2', name: 'Student Barcode Sheet', employeePath: '/employee/barcode-sheet' }),
        expect.objectContaining({ id: 'import_history', employeePath: '/employee/import-history' }),
        expect.objectContaining({ id: 'dispatch_history', employeePath: '/employee/dispatch-history' }),
      ]));
    });
  });
});
