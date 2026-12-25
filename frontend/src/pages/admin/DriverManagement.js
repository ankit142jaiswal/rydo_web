import React, { useState } from 'react';
import axios from 'axios';
import {
  Box,
  Grid,
  Card,
  CardContent,
  Typography,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Avatar,
  IconButton,
  Pagination,
  InputAdornment,
  Tabs,
  Tab,
  Divider,
  CircularProgress,
  Alert,
  Tooltip,
} from '@mui/material';
import {
  Person,
  Search,
  FilterList,
  Visibility,
  Edit,
  Block,
  CheckCircle,
  Star,
  Phone,
  Verified,
  Description,
  CheckCircleOutline,
  CancelOutlined,
  ImageSearch,
  HourglassEmpty,
  Close,
} from '@mui/icons-material';

// ─── constants ───────────────────────────────────────────────────────────────
const DOC_KEYS = ['license', 'aadhaar', 'rc', 'insurance'];
const DOC_LABELS = {
  license: 'Driving License',
  aadhaar: 'Aadhaar Card',
  rc: 'Vehicle RC',
  insurance: 'Insurance',
};
// insurance is optional — account verification doesn't require it
const REQUIRED_DOCS = ['license', 'aadhaar', 'rc'];

// ─── helpers ─────────────────────────────────────────────────────────────────
const token = () => localStorage.getItem('token') || sessionStorage.getItem('token') || '';

const authHeaders = () => ({ Authorization: `Bearer ${token()}` });

/** Returns the number the driver entered for a given docKey, or '' if none. */
const docNumber = (driver, key) => {
  const d = driver?.driverDetails || {};
  if (key === 'license') return d.licenseNumber || '';
  if (key === 'aadhaar') return d.aadhaarLast4 ? `XXXX XXXX ${d.aadhaarLast4}` : '';
  return d.documents?.[key] || '';
};

const statusColor = (s) =>
  s === 'verified' ? 'success' : s === 'rejected' ? 'error' : s === 'pending' ? 'warning' : 'default';

const statusIcon = (s) => {
  if (s === 'verified') return <CheckCircleOutline fontSize="small" color="success" />;
  if (s === 'rejected') return <CancelOutlined fontSize="small" color="error" />;
  if (s === 'pending') return <HourglassEmpty fontSize="small" color="warning" />;
  return <Description fontSize="small" color="disabled" />;
};

// ─── DocumentsTab ─────────────────────────────────────────────────────────────
/**
 * Shows each KYC document with its current status, the number the driver
 * entered, and Verify / Reject buttons.  Calls the backend on every action
 * and refreshes the driver record when done.
 */
function DocumentsTab({ driver, onRefresh }) {
  const [busy, setBusy] = useState(null);       // docKey currently being saved
  const [rejectKey, setRejectKey] = useState(null);  // docKey for reject dialog
  const [rejectNote, setRejectNote] = useState('');
  const [imgKey, setImgKey] = useState(null);   // docKey whose image is open
  const [imgUrl, setImgUrl] = useState(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const docStatus = driver?.driverDetails?.docStatus || {};
  const docNotes  = driver?.driverDetails?.docNotes  || {};
  const docFiles  = driver?.driverDetails?.docFiles  || {};

  // ── view image ──────────────────────────────────────────────────────────────
  const handleViewImage = async (key) => {
    setImgKey(key);
    setImgUrl(null);
    setImgError(null);
    setImgLoading(true);
    try {
      const res = await axios.get(
        `/api/admin/drivers/${driver._id}/documents/${key}/file`,
        { headers: authHeaders(), responseType: 'blob' }
      );
      setImgUrl(URL.createObjectURL(res.data));
    } catch {
      setImgError('Could not load image.');
    } finally {
      setImgLoading(false);
    }
  };

  const closeImage = () => {
    if (imgUrl) URL.revokeObjectURL(imgUrl);
    setImgKey(null);
    setImgUrl(null);
    setImgError(null);
  };

  // ── review ──────────────────────────────────────────────────────────────────
  const review = async (key, status, note = '') => {
    setBusy(key);
    setActionError(null);
    try {
      await axios.put(
        `/api/admin/drivers/${driver._id}/documents/${key}`,
        { status, note },
        { headers: authHeaders() }
      );
      await onRefresh(driver._id);
    } catch (err) {
      setActionError(
        err?.response?.data?.message || `Failed to ${status} document`
      );
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = (key) => review(key, 'verified');

  const handleRejectOpen = (key) => {
    setRejectKey(key);
    setRejectNote(docNotes[key] || '');
  };

  const handleRejectConfirm = async () => {
    if (!rejectKey) return;
    await review(rejectKey, 'rejected', rejectNote);
    setRejectKey(null);
    setRejectNote('');
  };

  // ── derived: is the whole account now fully verified? ──────────────────────
  const allRequired = REQUIRED_DOCS.every(k => docStatus[k] === 'verified');

  return (
    <Box>
      {/* Overall verification badge */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <Typography variant="subtitle1" fontWeight={600}>Account verification:</Typography>
        {driver?.isVerified
          ? <Chip icon={<Verified />} label="Verified" color="success" />
          : allRequired
            ? <Chip label="All required docs verified — save pending" color="warning" />
            : <Chip label="Pending — review documents below" color="default" />
        }
      </Box>

      {actionError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      <Grid container spacing={2}>
        {DOC_KEYS.map((key) => {
          const number   = docNumber(driver, key);
          const status   = number ? (docStatus[key] || 'pending') : 'none';
          const note     = docNotes[key] || '';
          const hasFile  = !!docFiles[key];
          const required = REQUIRED_DOCS.includes(key);
          const isBusy   = busy === key;

          return (
            <Grid item xs={12} key={key}>
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                  {/* Icon + label */}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 160 }}>
                    {statusIcon(status)}
                    <Box>
                      <Typography variant="subtitle2">
                        {DOC_LABELS[key]}
                        {!required && (
                          <Typography component="span" variant="caption" color="text.secondary"> (optional)</Typography>
                        )}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {number || 'Not entered yet'}
                      </Typography>
                    </Box>
                  </Box>

                  {/* Status chip */}
                  <Box sx={{ flex: 1 }}>
                    <Chip
                      label={status === 'none' ? 'Not submitted' : status.charAt(0).toUpperCase() + status.slice(1)}
                      color={statusColor(status)}
                      size="small"
                    />
                    {status === 'rejected' && note && (
                      <Typography variant="caption" color="error" display="block" sx={{ mt: 0.5 }}>
                        Reason: {note}
                      </Typography>
                    )}
                  </Box>

                  {/* Actions */}
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    {/* View image */}
                    <Tooltip title={hasFile ? 'View uploaded image' : 'No image uploaded'}>
                      <span>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<ImageSearch />}
                          disabled={!hasFile || isBusy}
                          onClick={() => handleViewImage(key)}
                        >
                          View
                        </Button>
                      </span>
                    </Tooltip>

                    {/* Verify */}
                    <Tooltip title={
                      !number ? 'Driver has not entered this document number' :
                      !hasFile ? 'Driver has not uploaded an image yet' : 'Mark as verified'
                    }>
                      <span>
                        <Button
                          size="small"
                          variant="contained"
                          color="success"
                          startIcon={isBusy ? <CircularProgress size={14} color="inherit" /> : <CheckCircleOutline />}
                          disabled={!number || !hasFile || isBusy || status === 'verified'}
                          onClick={() => handleVerify(key)}
                        >
                          {status === 'verified' ? 'Verified' : 'Verify'}
                        </Button>
                      </span>
                    </Tooltip>

                    {/* Reject */}
                    <Tooltip title={!number ? 'Driver has not entered this document number' : 'Reject with reason'}>
                      <span>
                        <Button
                          size="small"
                          variant="outlined"
                          color="error"
                          startIcon={isBusy ? <CircularProgress size={14} color="inherit" /> : <CancelOutlined />}
                          disabled={!number || isBusy || status === 'rejected'}
                          onClick={() => handleRejectOpen(key)}
                        >
                          {status === 'rejected' ? 'Rejected' : 'Reject'}
                        </Button>
                      </span>
                    </Tooltip>
                  </Box>
                </Box>
              </Paper>
            </Grid>
          );
        })}
      </Grid>

      {/* ── Reject dialog ─────────────────────────────────────────────────── */}
      <Dialog open={!!rejectKey} onClose={() => setRejectKey(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Reject — {rejectKey ? DOC_LABELS[rejectKey] : ''}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Provide a reason so the driver knows what to fix.
          </Typography>
          <TextField
            autoFocus
            fullWidth
            multiline
            rows={3}
            label="Reason (optional)"
            value={rejectNote}
            onChange={e => setRejectNote(e.target.value)}
            inputProps={{ maxLength: 200 }}
            helperText={`${rejectNote.length}/200`}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejectKey(null)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={handleRejectConfirm}>
            Confirm Reject
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── Image viewer dialog ───────────────────────────────────────────── */}
      <Dialog open={!!imgKey} onClose={closeImage} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {imgKey ? DOC_LABELS[imgKey] : ''} — {driver?.name}
          <IconButton onClick={closeImage} size="small"><Close /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ textAlign: 'center', minHeight: 300 }}>
          {imgLoading && <CircularProgress sx={{ mt: 6 }} />}
          {imgError  && <Alert severity="error">{imgError}</Alert>}
          {imgUrl && (
            <img
              src={imgUrl}
              alt="document"
              style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 8 }}
            />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeImage}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
const DriverManagement = () => {
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    search: '',
    status: 'all',
    verificationStatus: 'all',
    isOnline: 'all',
  });
  const [selectedDriver, setSelectedDriver] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState(null);
  const [tabValue, setTabValue] = useState(0);
  const [page, setPage] = useState(1);
  const driversPerPage = 10;

  // ── data fetching ──────────────────────────────────────────────────────────
  const fetchDrivers = async () => {
    try {
      setLoading(true);
      const response = await axios.get(
        `/api/admin/users?role=driver&t=${Date.now()}`,
        { headers: authHeaders() }
      );
      if (response.data.success) setDrivers(response.data.users);
    } catch (error) {
      console.error('Error fetching drivers:', error);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Refresh a single driver in the list (called after a document review action).
   * Falls back to a full list refresh if the per-driver endpoint isn't available.
   */
  const refreshDriver = async (driverId) => {
    try {
      const res = await axios.get(
        `/api/admin/users?role=driver&t=${Date.now()}`,
        { headers: authHeaders() }
      );
      if (res.data.success) {
        const updated = res.data.users.find(d => d._id === driverId);
        if (updated) {
          setDrivers(prev => prev.map(d => d._id === driverId ? updated : d));
          setSelectedDriver(updated);
        }
      }
    } catch {
      await fetchDrivers();
    }
  };

  React.useEffect(() => { fetchDrivers(); }, []);

  // ── computed stats ─────────────────────────────────────────────────────────
  const stats = React.useMemo(() => ({
    total:     drivers.length,
    active:    drivers.filter(d => d.isActive !== false).length,
    online:    drivers.filter(d => d.driverDetails?.isOnline).length,
    pending:   drivers.filter(d => !d.isVerified).length,
    verified:  drivers.filter(d => d.isVerified).length,
  }), [drivers]);

  // ── colour helpers ─────────────────────────────────────────────────────────
  const getStatusColor    = s => s === 'active'   ? 'success' : s === 'suspended' ? 'error' : 'warning';
  const getVerifColor     = s => s === 'verified'  ? 'success' : s === 'pending'   ? 'warning' : 'error';

  // ── handlers ──────────────────────────────────────────────────────────────
  const handleFilterChange = (field, value) => setFilters(prev => ({ ...prev, [field]: value }));

  const handleViewDetails = (driver) => {
    setSelectedDriver(driver);
    setTabValue(0);
    setDialogOpen(true);
  };

  const handleEditDriver = (driver) => { setEditingDriver(driver); setEditDialogOpen(true); };

  const handleBlockDriver = async (driver) => {
    try {
      const newStatus = driver.isActive === false ? true : false;
      const res = await axios.put(
        `/api/admin/users/${driver._id}/status`,
        { isActive: newStatus },
        { headers: authHeaders() }
      );
      if (res.data.success) {
        setDrivers(prev => prev.map(d => d._id === driver._id ? res.data.user : d));
      }
    } catch (error) {
      console.error('Error updating driver status:', error);
    }
  };

  // ── filter + paginate ──────────────────────────────────────────────────────
  const filteredDrivers = drivers.filter(driver => {
    const q = filters.search.toLowerCase();
    const matchesSearch =
      driver.name?.toLowerCase().includes(q) ||
      driver.phone?.includes(q) ||
      driver.driverDetails?.vehicleNumber?.toLowerCase().includes(q);

    const matchesStatus =
      filters.status === 'all' ||
      (filters.status === 'active'    &&  (driver.isActive !== false)) ||
      (filters.status === 'suspended' && driver.isActive === false);

    const matchesVerif =
      filters.verificationStatus === 'all' ||
      (filters.verificationStatus === 'verified' &&  driver.isVerified) ||
      (filters.verificationStatus === 'pending'  && !driver.isVerified);

    const matchesOnline =
      filters.isOnline === 'all' ||
      (filters.isOnline === 'online'  &&  driver.driverDetails?.isOnline) ||
      (filters.isOnline === 'offline' && !driver.driverDetails?.isOnline);

    return matchesSearch && matchesStatus && matchesVerif && matchesOnline;
  });

  const paginatedDrivers = filteredDrivers.slice(
    (page - 1) * driversPerPage,
    page * driversPerPage
  );
  const totalPages = Math.ceil(filteredDrivers.length / driversPerPage);

  // ── render ─────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Typography variant="h4" gutterBottom>🚗 Driver Management</Typography>

      {/* Stats Cards */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        {[
          { label: 'Total',    value: stats.total,    color: 'text.primary' },
          { label: 'Active',   value: stats.active,   color: 'success.main' },
          { label: 'Online',   value: stats.online,   color: 'primary.main' },
          { label: 'Pending',  value: stats.pending,  color: 'warning.main' },
          { label: 'Verified', value: stats.verified, color: 'success.dark' },
        ].map(s => (
          <Grid item xs={6} sm={4} md={2.4} key={s.label}>
            <Card>
              <CardContent sx={{ py: 1.5 }}>
                <Typography variant="h6" color={s.color}>{s.value}</Typography>
                <Typography variant="body2" color="text.secondary">{s.label}</Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      {/* Filters */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Grid container spacing={2} alignItems="center">
            <Grid item xs={12} md={4}>
              <TextField
                fullWidth size="small"
                placeholder="Search by name, phone or vehicle…"
                value={filters.search}
                onChange={e => handleFilterChange('search', e.target.value)}
                InputProps={{ startAdornment: <InputAdornment position="start"><Search /></InputAdornment> }}
              />
            </Grid>
            {[
              { field: 'status',             label: 'Status',       items: [['all','All'],['active','Active'],['suspended','Suspended']] },
              { field: 'verificationStatus', label: 'Verification', items: [['all','All'],['verified','Verified'],['pending','Pending']] },
              { field: 'isOnline',           label: 'Online',       items: [['all','All'],['online','Online'],['offline','Offline']] },
            ].map(f => (
              <Grid item xs={12} md={2.5} key={f.field}>
                <FormControl fullWidth size="small">
                  <InputLabel>{f.label}</InputLabel>
                  <Select
                    value={filters[f.field]}
                    label={f.label}
                    onChange={e => handleFilterChange(f.field, e.target.value)}
                  >
                    {f.items.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
                  </Select>
                </FormControl>
              </Grid>
            ))}
          </Grid>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>Drivers ({filteredDrivers.length})</Typography>
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Driver</TableCell>
                  <TableCell>Vehicle</TableCell>
                  <TableCell>Account</TableCell>
                  <TableCell>Verified</TableCell>
                  <TableCell>Rating</TableCell>
                  <TableCell>Rides</TableCell>
                  <TableCell>Earnings</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {paginatedDrivers.map(driver => (
                  <TableRow key={driver._id} hover>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Avatar sx={{ width: 32, height: 32, fontSize: 14 }}>
                          {driver.name?.charAt(0).toUpperCase()}
                        </Avatar>
                        <Box>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            <Typography variant="subtitle2">{driver.name}</Typography>
                            {driver.driverDetails?.isOnline && (
                              <Chip label="Online" color="success" size="small" sx={{ height: 16, fontSize: 10 }} />
                            )}
                          </Box>
                          <Typography variant="caption" color="text.secondary">{driver.phone}</Typography>
                        </Box>
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">
                        {driver.driverDetails?.vehicleType || '—'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {driver.driverDetails?.vehicleNumber || ''}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={driver.isActive === false ? 'Suspended' : 'Active'}
                        color={driver.isActive === false ? 'error' : 'success'}
                        size="small"
                      />
                    </TableCell>
                    <TableCell>
                      {driver.isVerified
                        ? <Chip icon={<CheckCircle sx={{ fontSize: '14px !important' }} />} label="Verified" color="success" size="small" />
                        : <Chip label="Pending" color="warning" size="small" />
                      }
                    </TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Star sx={{ fontSize: 14, color: '#FFD700' }} />
                        <Typography variant="body2">{driver.driverDetails?.rating ?? '—'}</Typography>
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">{driver.driverDetails?.totalRides || 0}</Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" color="success.main">
                        ₹{(driver.driverDetails?.earnings || 0).toLocaleString()}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Tooltip title="View details & review documents">
                        <IconButton size="small" onClick={() => handleViewDetails(driver)}>
                          <Visibility />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Edit driver">
                        <IconButton size="small" onClick={() => handleEditDriver(driver)}>
                          <Edit />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={driver.isActive === false ? 'Unblock' : 'Block'}>
                        <IconButton
                          size="small"
                          color={driver.isActive === false ? 'success' : 'error'}
                          onClick={() => handleBlockDriver(driver)}
                        >
                          {driver.isActive === false ? <CheckCircle /> : <Block />}
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
                {paginatedDrivers.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">No drivers match the current filters.</Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>

          <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
            <Pagination count={totalPages} page={page} onChange={(_, v) => setPage(v)} color="primary" />
          </Box>
        </CardContent>
      </Card>

      {/* ── Driver Details Dialog ─────────────────────────────────────────── */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{selectedDriver?.name}</span>
          {selectedDriver?.isVerified
            ? <Chip icon={<CheckCircle />} label="Account Verified" color="success" size="small" />
            : <Chip label="Pending Verification" color="warning" size="small" />
          }
        </DialogTitle>
        <DialogContent dividers>
          {selectedDriver && (
            <Box>
              <Tabs value={tabValue} onChange={(_, v) => setTabValue(v)} sx={{ mb: 2 }}>
                <Tab label="Personal" />
                <Tab label="Vehicle" />
                <Tab label="Documents" />
                <Tab label="Performance" />
              </Tabs>

              {/* Personal */}
              {tabValue === 0 && (
                <Grid container spacing={3}>
                  <Grid item xs={12} md={6}>
                    {[
                      ['Full Name',  selectedDriver.name],
                      ['Email',      selectedDriver.email],
                      ['Phone',      selectedDriver.phone],
                      ['Joined',     new Date(selectedDriver.createdAt).toLocaleDateString()],
                    ].map(([label, value]) => (
                      <Box key={label} sx={{ mb: 2 }}>
                        <Typography variant="caption" color="text.secondary">{label}</Typography>
                        <Typography variant="body1">{value || '—'}</Typography>
                      </Box>
                    ))}
                  </Grid>
                  <Grid item xs={12} md={6}>
                    <Box sx={{ mb: 2 }}>
                      <Typography variant="caption" color="text.secondary">Account Status</Typography>
                      <Box><Chip
                        label={selectedDriver.isActive === false ? 'Suspended' : 'Active'}
                        color={selectedDriver.isActive === false ? 'error' : 'success'}
                        size="small"
                      /></Box>
                    </Box>
                    <Box sx={{ mb: 2 }}>
                      <Typography variant="caption" color="text.secondary">Verification</Typography>
                      <Box><Chip
                        label={selectedDriver.isVerified ? 'Verified' : 'Pending'}
                        color={selectedDriver.isVerified ? 'success' : 'warning'}
                        size="small"
                      /></Box>
                    </Box>
                    <Box sx={{ mb: 2 }}>
                      <Typography variant="caption" color="text.secondary">Online Now</Typography>
                      <Box><Chip
                        label={selectedDriver.driverDetails?.isOnline ? 'Yes' : 'No'}
                        color={selectedDriver.driverDetails?.isOnline ? 'success' : 'default'}
                        size="small"
                      /></Box>
                    </Box>
                  </Grid>
                </Grid>
              )}

              {/* Vehicle */}
              {tabValue === 1 && (
                <Grid container spacing={2}>
                  {[
                    ['Vehicle Type',   selectedDriver.driverDetails?.vehicleType],
                    ['Vehicle Number', selectedDriver.driverDetails?.vehicleNumber],
                    ['Model',          selectedDriver.driverDetails?.vehicleModel],
                    ['License No.',    selectedDriver.driverDetails?.licenseNumber],
                  ].map(([label, value]) => (
                    <Grid item xs={12} sm={6} key={label}>
                      <Typography variant="caption" color="text.secondary">{label}</Typography>
                      <Typography variant="body1">{value || '—'}</Typography>
                    </Grid>
                  ))}
                </Grid>
              )}

              {/* Documents — the new review tab */}
              {tabValue === 2 && (
                <DocumentsTab
                  driver={selectedDriver}
                  onRefresh={refreshDriver}
                />
              )}

              {/* Performance */}
              {tabValue === 3 && (
                <Grid container spacing={3}>
                  {[
                    ['Total Rides',   selectedDriver.driverDetails?.totalRides || 0, 'text.primary'],
                    ['Rating',        `${selectedDriver.driverDetails?.rating ?? '—'} ★`, '#B8860B'],
                    ['Total Earnings',`₹${(selectedDriver.driverDetails?.earnings || 0).toLocaleString()}`, 'success.main'],
                  ].map(([label, value, color]) => (
                    <Grid item xs={12} sm={4} key={label}>
                      <Typography variant="caption" color="text.secondary">{label}</Typography>
                      <Typography variant="h5" color={color}>{value}</Typography>
                    </Grid>
                  ))}
                </Grid>
              )}
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Close</Button>
          {tabValue !== 2 && (
            <Button variant="outlined" onClick={() => setTabValue(2)}>
              Go to Documents
            </Button>
          )}
        </DialogActions>
      </Dialog>

      {/* ── Edit Driver Dialog ────────────────────────────────────────────── */}
      <Dialog open={editDialogOpen} onClose={() => setEditDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit Driver — {editingDriver?.name}</DialogTitle>
        <DialogContent>
          {editingDriver && (
            <Box sx={{ pt: 2 }}>
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <TextField
                    fullWidth label="Phone Number"
                    value={editingDriver.phone || ''}
                    onChange={e => setEditingDriver({ ...editingDriver, phone: e.target.value })}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    fullWidth label="Email"
                    value={editingDriver.email || ''}
                    onChange={e => setEditingDriver({ ...editingDriver, email: e.target.value })}
                  />
                </Grid>
              </Grid>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={async () => {
              try {
                const res = await axios.put(
                  `/api/admin/drivers/${editingDriver._id}`,
                  { phone: editingDriver.phone, email: editingDriver.email },
                  { headers: authHeaders() }
                );
                if (res.data.success) {
                  setDrivers(prev => prev.map(d => d._id === editingDriver._id ? res.data.driver : d));
                  setEditDialogOpen(false);
                }
              } catch (error) {
                console.error('Error updating driver:', error);
              }
            }}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default DriverManagement;
