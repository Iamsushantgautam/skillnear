import React, { useEffect, useState, useCallback } from 'react';
import { Archive, Ban, Calculator, Edit, Eye, Play, Plus, Sliders } from 'lucide-react';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import { formatDateTime } from '../../utils/istTime';
import { showToast } from '../../components/DialogProvider';
import PageHeader from '../../components/PageHeader';
import Button from '../../components/Button';
import Dropdown from '../../components/Dropdown';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import { LoadingState, EmptyState, ErrorBanner } from '../../components/Feedback';
import { FieldError, clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../../components/FormField';
import { formatInr } from '../../components/finance/financeFormat';

const RULE_EMPTY = {
  ruleKey: '',
  name: '',
  description: '',
  type: 'GST',
  valueType: 'PERCENTAGE',
  ratePercent: '18',
  fixedInr: '0',
  calculationBase: 'TAXABLE_SUBTOTAL',
  taxInclusion: 'EXCLUSIVE',
  payer: 'CUSTOMER',
  recipient: 'COMPANY',
  remittedBy: 'COMPANY',
  priority: '100',
  conflictGroup: '',
  effectiveFrom: '',
  effectiveTo: '',
  scopeLevel: 'GLOBAL',
  cities: '',
  pincodes: '',
};

const SETTINGS_FIELD_IDS = {
  defaultProviderCommissionPercent: 'br-settings-comm',
  defaultCustomerTaxPercent: 'br-settings-tax',
  maxOutstandingDueInr: 'br-max-due',
  warningThresholdInr: 'br-warn-due',
  minPartialSettlementInr: 'br-min-partial',
};

const RULE_FIELD_IDS = {
  ruleKey: 'br-rule-key',
  name: 'br-rule-name',
  ratePercent: 'br-rule-rate',
  fixedInr: 'br-rule-fixed',
};

const BillingRulesSettingsPage = () => {
  const [rules, setRules] = useState([]);
  const [hasPublishedRules, setHasPublishedRules] = useState(false);
  const [rulesLoading, setRulesLoading] = useState(true);
  const [error, setError] = useState('');

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState('');
  const [ruleForm, setRuleForm] = useState(RULE_EMPTY);
  const [ruleErrors, setRuleErrors] = useState({});
  const [ruleFormError, setRuleFormError] = useState('');
  const [ruleSaving, setRuleSaving] = useState(false);
  const [versionsModal, setVersionsModal] = useState(null);

  const [previewInput, setPreviewInput] = useState({
    catalogAmountInr: '500',
    discountInr: '0',
    paymentMethod: 'cash_on_delivery',
    bookingMode: 'FIXED_PRICE',
    city: 'Lucknow',
    pincode: '',
  });
  const [previewResult, setPreviewResult] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [settings, setSettings] = useState({
    settlementRestrictionEnabled: false,
    maxOutstandingDueInr: '1000',
    warningThresholdInr: '700',
    allowPartialSettlement: true,
    minPartialSettlementInr: '100',
    defaultProviderCommissionPercent: '',
    defaultCustomerTaxPercent: '',
    isRateConfigComplete: true,
  });
  const [gatewayStatus, setGatewayStatus] = useState(null);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsErrors, setSettingsErrors] = useState({});

  const loadRules = useCallback(async () => {
    setRulesLoading(true);
    try {
      const { data } = await api.get('/api/admin/billing/rules');
      setRules(data.rules || []);
      setHasPublishedRules(Boolean(data.hasPublishedRules));
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load billing rules.'));
    } finally {
      setRulesLoading(false);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const { data } = await api.get('/api/admin/billing/settings', { params: { _ts: Date.now() } });
      if (data?.settings) {
        const rawComm = data.settings.defaultProviderCommissionPercent;
        const rawTax = data.settings.defaultCustomerTaxPercent;
        const hasComm = rawComm !== null && rawComm !== undefined && rawComm !== '' && Number.isFinite(Number(rawComm));
        const hasTax = rawTax !== null && rawTax !== undefined && rawTax !== '' && Number.isFinite(Number(rawTax));
        setSettings({
          settlementRestrictionEnabled: Boolean(data.settings.settlementRestrictionEnabled),
          maxOutstandingDueInr: String(data.settings.maxOutstandingDueInr ?? 1000),
          warningThresholdInr: String(data.settings.warningThresholdInr ?? 700),
          allowPartialSettlement: Boolean(data.settings.allowPartialSettlement),
          minPartialSettlementInr: String(data.settings.minPartialSettlementInr ?? 100),
          defaultProviderCommissionPercent: hasComm ? String(Number(rawComm)) : '',
          defaultCustomerTaxPercent: hasTax ? String(Number(rawTax)) : '',
          isRateConfigComplete: Boolean(data.settings.isRateConfigComplete) && hasComm && hasTax,
        });
      }
      setGatewayStatus(data?.gatewayStatus || null);
      setSettingsLoaded(true);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load billing settings.'));
      setSettingsLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadRules();
    loadSettings();
  }, [loadRules, loadSettings]);

  const buildRulePayload = () => ({
    ruleKey: ruleForm.ruleKey.trim(),
    name: ruleForm.name.trim(),
    description: ruleForm.description.trim(),
    type: ruleForm.type,
    valueType: ruleForm.valueType,
    ratePercent: ruleForm.valueType === 'PERCENTAGE' ? Number(ruleForm.ratePercent) : 0,
    fixedInr: ruleForm.valueType === 'FIXED_PAISE' ? Number(ruleForm.fixedInr) : 0,
    calculationBase: ruleForm.calculationBase,
    taxInclusion: ruleForm.taxInclusion,
    payer: ruleForm.payer,
    recipient: ruleForm.recipient,
    remittedBy: ruleForm.remittedBy,
    priority: Number(ruleForm.priority || 100),
    conflictGroup: ruleForm.conflictGroup.trim(),
    effectiveFrom: ruleForm.effectiveFrom || undefined,
    effectiveTo: ruleForm.effectiveTo || null,
    scope: {
      level: ruleForm.scopeLevel,
      cities: ruleForm.cities.split(',').map((c) => c.trim()).filter(Boolean),
      pincodes: ruleForm.pincodes.split(',').map((p) => p.trim()).filter(Boolean),
      categoryIds: [],
      serviceIds: [],
      bookingModes: [],
    },
  });

  const handleSaveRule = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!editingRuleId && ruleForm.ruleKey.trim().length < 2) errs.ruleKey = 'Enter a stable rule key (min 2 chars).';
    if (ruleForm.name.trim().length < 2) errs.name = 'Display name is required.';
    if (ruleForm.valueType === 'PERCENTAGE') {
      const r = Number(ruleForm.ratePercent);
      if (ruleForm.ratePercent === '' || !Number.isFinite(r) || r < 0 || r > 100) errs.ratePercent = 'Enter 0–100.';
    } else {
      const f = Number(ruleForm.fixedInr);
      if (ruleForm.fixedInr === '' || !Number.isFinite(f) || f < 0) errs.fixedInr = 'Enter a non-negative amount.';
    }
    if (Object.keys(errs).length > 0) {
      setRuleErrors(errs);
      focusFirstInvalidField(errs, RULE_FIELD_IDS);
      return;
    }
    setRuleSaving(true);
    setRuleErrors({});
    setRuleFormError('');
    try {
      const payload = buildRulePayload();
      if (editingRuleId) {
        await api.put(`/api/admin/billing/rules/${editingRuleId}`, payload);
        showToast({ message: 'Billing rule updated.', tone: 'success' });
      } else {
        await api.post('/api/admin/billing/rules', payload);
        showToast({ message: 'Draft rule created.', tone: 'success' });
      }
      setRuleModalOpen(false);
      await loadRules();
    } catch (err) {
      const mapped = extractApiFieldErrors(err, { fallbackMessage: 'Could not save rule.' });
      setRuleErrors(mapped.fieldErrors);
      setRuleFormError(mapped.formError);
    } finally {
      setRuleSaving(false);
    }
  };

  const handleRuleAction = async (id, action) => {
    try {
      await api.post(`/api/admin/billing/rules/${id}/${action}`, {});
      showToast({ message: `Rule ${action}d.`, tone: 'success' });
      await loadRules();
    } catch (err) {
      setError(formatAdminApiError(err, `Failed to ${action} rule.`));
    }
  };

  const handleOpenVersions = async (rule) => {
    try {
      const { data } = await api.get(`/api/admin/billing/rules/${rule._id}/versions`);
      setVersionsModal({ rule, versions: data.versions || [] });
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load version history.'));
    }
  };

  const handlePreview = async (draftRule = null) => {
    setPreviewLoading(true);
    setError('');
    try {
      const { data } = await api.post('/api/admin/billing/preview', {
        catalogAmountInr: Number(previewInput.catalogAmountInr || 500),
        discountInr: Number(previewInput.discountInr || 0),
        paymentMethod: previewInput.paymentMethod,
        bookingMode: previewInput.bookingMode,
        city: previewInput.city,
        pincode: previewInput.pincode,
        ...(draftRule ? { draftRule } : {}),
      });
      setPreviewResult(data);
    } catch (err) {
      setError(formatAdminApiError(err, 'Preview failed.'));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    const commNum = Number(settings.defaultProviderCommissionPercent);
    const taxNum = Number(settings.defaultCustomerTaxPercent);
    const errs = {};
    if (settings.defaultProviderCommissionPercent === '' || !Number.isFinite(commNum) || commNum < 0 || commNum > 100) {
      errs.defaultProviderCommissionPercent = 'Enter a valid percentage (0–100).';
    }
    if (settings.defaultCustomerTaxPercent === '' || !Number.isFinite(taxNum) || taxNum < 0 || taxNum > 100) {
      errs.defaultCustomerTaxPercent = 'Enter a valid percentage (0–100).';
    }
    if (Object.keys(errs).length > 0) {
      setSettingsErrors(errs);
      focusFirstInvalidField(errs, SETTINGS_FIELD_IDS);
      return;
    }
    setSettingsSaving(true);
    setSettingsErrors({});
    setError('');
    try {
      await api.put('/api/admin/billing/settings', {
        settlementRestrictionEnabled: settings.settlementRestrictionEnabled,
        maxOutstandingDueInr: Number(settings.maxOutstandingDueInr),
        warningThresholdInr: Number(settings.warningThresholdInr),
        allowPartialSettlement: settings.allowPartialSettlement,
        minPartialSettlementInr: Number(settings.minPartialSettlementInr),
        defaultProviderCommissionPercent: commNum,
        defaultCustomerTaxPercent: taxNum,
      });
      await Promise.all([loadSettings(), loadRules()]);
      showToast({ message: 'Billing rates and limits saved.', tone: 'success' });
    } catch (err) {
      const mapped = extractApiFieldErrors(err, { fallbackMessage: 'Could not save settings.' });
      setSettingsErrors(mapped.fieldErrors);
      if (mapped.formError) setError(mapped.formError);
    } finally {
      setSettingsSaving(false);
    }
  };

  const openEditRule = (rule) => {
    setEditingRuleId(rule._id);
    setRuleErrors({});
    setRuleFormError('');
    setRuleForm({
      ruleKey: rule.ruleKey || '',
      name: rule.name || '',
      description: rule.description || '',
      type: rule.type || 'GST',
      valueType: rule.valueType || 'PERCENTAGE',
      ratePercent: String(rule.ratePercent ?? Number(rule.rateBps || 0) / 100),
      fixedInr: String(rule.fixedInr ?? Number(rule.fixedPaise || 0) / 100),
      calculationBase: rule.calculationBase || 'TAXABLE_SUBTOTAL',
      taxInclusion: rule.taxInclusion || 'EXCLUSIVE',
      payer: rule.payer || 'CUSTOMER',
      recipient: rule.recipient || 'COMPANY',
      remittedBy: rule.remittedBy || 'COMPANY',
      priority: String(rule.priority ?? 100),
      conflictGroup: rule.conflictGroup || '',
      effectiveFrom: rule.effectiveFrom ? String(rule.effectiveFrom).slice(0, 10) : '',
      effectiveTo: rule.effectiveTo ? String(rule.effectiveTo).slice(0, 10) : '',
      scopeLevel: rule.scope?.level || 'GLOBAL',
      cities: (rule.scope?.cities || []).join(', '),
      pincodes: (rule.scope?.pincodes || []).join(', '),
    });
    setRuleModalOpen(true);
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Billing Rules & Settings"
        description="Configure default commission and tax rates, fee rules, settlement limits, versions, and pricing previews in one place."
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={<Plus size={15} />}
            onClick={() => {
              setEditingRuleId('');
              setRuleErrors({});
              setRuleFormError('');
              setRuleForm(RULE_EMPTY);
              setRuleModalOpen(true);
            }}
          >
            New Rule
          </Button>
        }
      />

      {error && <ErrorBanner message={error} />}

      {/* Consolidated Rates & Settlement Settings */}
      <section className="section-block">
        <div className="section-heading">
          <h2 className="section-heading__title">Default rates &amp; settlement limits</h2>
          <span className="section-heading__meta">
            {gatewayStatus?.configured
              ? `Gateway: Razorpay ${gatewayStatus.mode}${gatewayStatus.webhookConfigured ? ' (webhook ready)' : ' (webhook secret missing)'}`
              : 'Gateway not configured'}
          </span>
        </div>
        {!settings.isRateConfigComplete && (
          <ErrorBanner message="Default Platform Commission (%) and Platform Fee & Tax (%) are required to unlock checkout." />
        )}
        <form onSubmit={handleSaveSettings} className="auth-form" style={{ maxWidth: 760 }} noValidate>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <div className="form-field">
              <label htmlFor="br-settings-comm" className="form-label">Platform Commission (%)</label>
              <input
                id="br-settings-comm"
                type="number"
                min="0"
                max="100"
                step="0.01"
                className={`input-field num${settingsErrors.defaultProviderCommissionPercent ? ' is-invalid' : ''}`}
                value={settings.defaultProviderCommissionPercent}
                onChange={(e) => {
                  setSettings({ ...settings, defaultProviderCommissionPercent: e.target.value });
                  setSettingsErrors((prev) => clearFieldError(prev, 'defaultProviderCommissionPercent'));
                }}
              />
              <FieldError error={settingsErrors.defaultProviderCommissionPercent} />
            </div>
            <div className="form-field">
              <label htmlFor="br-settings-tax" className="form-label">Platform Fee &amp; Tax (%)</label>
              <input
                id="br-settings-tax"
                type="number"
                min="0"
                max="100"
                step="0.01"
                className={`input-field num${settingsErrors.defaultCustomerTaxPercent ? ' is-invalid' : ''}`}
                value={settings.defaultCustomerTaxPercent}
                onChange={(e) => {
                  setSettings({ ...settings, defaultCustomerTaxPercent: e.target.value });
                  setSettingsErrors((prev) => clearFieldError(prev, 'defaultCustomerTaxPercent'));
                }}
              />
              <FieldError error={settingsErrors.defaultCustomerTaxPercent} />
            </div>
            <div className="form-field">
              <label htmlFor="br-max-due" className="form-label">Max Due Limit (₹)</label>
              <input
                id="br-max-due"
                type="number"
                min="0"
                step="1"
                className="input-field num"
                value={settings.maxOutstandingDueInr}
                onChange={(e) => setSettings({ ...settings, maxOutstandingDueInr: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label htmlFor="br-warn-due" className="form-label">Warning Threshold (₹)</label>
              <input
                id="br-warn-due"
                type="number"
                min="0"
                step="1"
                className="input-field num"
                value={settings.warningThresholdInr}
                onChange={(e) => setSettings({ ...settings, warningThresholdInr: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 500 }}>
              <input
                type="checkbox"
                checked={settings.settlementRestrictionEnabled}
                onChange={(e) => setSettings({ ...settings, settlementRestrictionEnabled: e.target.checked })}
              />
              Pause new bookings when due limit reached
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 500 }}>
              <input
                type="checkbox"
                checked={settings.allowPartialSettlement}
                onChange={(e) => setSettings({ ...settings, allowPartialSettlement: e.target.checked })}
              />
              Allow partial settlements
            </label>
            {settings.allowPartialSettlement && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                Min (₹)
                <input
                  id="br-min-partial"
                  type="number"
                  min="1"
                  step="1"
                  className="input-field num"
                  style={{ width: 96 }}
                  value={settings.minPartialSettlementInr}
                  onChange={(e) => setSettings({ ...settings, minPartialSettlementInr: e.target.value })}
                />
              </label>
            )}
          </div>

          <div>
            <Button type="submit" variant="primary" size="sm" loading={settingsSaving} disabled={!settingsLoaded}>
              Save Rates &amp; Settings
            </Button>
          </div>
        </form>
      </section>

      {/* Live Pricing & Settlement Preview */}
      <section className="section-block">
        <div className="section-heading">
          <h2 className="section-heading__title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Calculator size={15} /> Pricing &amp; settlement preview
          </h2>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
          <label className="form-field" style={{ width: 130 }}>
            <span className="form-label">Catalog (₹)</span>
            <input
              type="number"
              className="input-field num"
              value={previewInput.catalogAmountInr}
              onChange={(e) => setPreviewInput({ ...previewInput, catalogAmountInr: e.target.value })}
            />
          </label>
          <label className="form-field" style={{ width: 110 }}>
            <span className="form-label">Discount (₹)</span>
            <input
              type="number"
              className="input-field num"
              value={previewInput.discountInr}
              onChange={(e) => setPreviewInput({ ...previewInput, discountInr: e.target.value })}
            />
          </label>
          <label className="form-field" style={{ width: 140 }}>
            <span className="form-label">Method</span>
            <Dropdown
              value={previewInput.paymentMethod}
              onChange={(val) => setPreviewInput({ ...previewInput, paymentMethod: val })}
              options={[
                { value: 'cash_on_delivery', label: 'Cash' },
                { value: 'online', label: 'Online' },
              ]}
            />
          </label>
          <label className="form-field" style={{ width: 140 }}>
            <span className="form-label">Booking mode</span>
            <Dropdown
              value={previewInput.bookingMode}
              onChange={(val) => setPreviewInput({ ...previewInput, bookingMode: val })}
              options={[
                { value: 'FIXED_PRICE', label: 'Fixed price' },
                { value: 'HOURLY_PROVIDER', label: 'Hourly' },
              ]}
            />
          </label>
          <Button variant="outline" size="sm" loading={previewLoading} onClick={() => handlePreview()}>
            Run Preview
          </Button>
        </div>
        {previewResult?.summary && (
          <div className="metric-strip metric-strip--3">
            <div className="metric-item">
              <span className="metric-item__label">Customer payable</span>
              <span className="metric-item__value">₹{previewResult.summary.customerPayableInr.toFixed(2)}</span>
            </div>
            <div className="metric-item">
              <span className="metric-item__label">Provider net earnings</span>
              <span className="metric-item__value">₹{previewResult.summary.providerNetEarningsInr.toFixed(2)}</span>
            </div>
            <div className="metric-item">
              <span className="metric-item__label">
                {previewInput.paymentMethod === 'cash_on_delivery' ? 'Company due (cash)' : 'Retained online'}
              </span>
              <span className="metric-item__value">₹{previewResult.summary.companySettlementDueInr.toFixed(2)}</span>
            </div>
          </div>
        )}
      </section>

      {/* Custom Rules Table */}
      <section className="section-block">
        <div className="section-heading">
          <h2 className="section-heading__title">Custom fee, tax &amp; commission rules</h2>
          {!hasPublishedRules && (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                try {
                  await api.post('/api/admin/billing/rules/seed-defaults', {});
                  showToast({ message: 'Baseline rules seeded.', tone: 'success' });
                  await loadRules();
                } catch (err) {
                  setError(formatAdminApiError(err, 'Could not seed rules.'));
                }
              }}
            >
              Seed baseline rules
            </Button>
          )}
        </div>
        {rulesLoading ? (
          <LoadingState label="Loading billing rules…" />
        ) : rules.length === 0 ? (
          <EmptyState
            icon={<Sliders size={26} strokeWidth={1.5} />}
            title="No custom billing rules"
            description="Default commission and tax rates above apply to all new bookings."
          />
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Type &amp; Value</th>
                  <th>Payer / Remitter</th>
                  <th>Scope / Priority</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r._id}>
                    <td className="cell-primary">
                      <div className="entity-cell__text">
                        <span className="entity-cell__title">{r.name}</span>
                        <span className="entity-cell__sub mono">{r.ruleKey} · v{r.version || 1}</span>
                      </div>
                    </td>
                    <td className="num">
                      <div>{r.type}</div>
                      <span className="entity-cell__sub">
                        {r.valueType === 'PERCENTAGE' ? `${r.ratePercent}% (${r.taxInclusion})` : formatInr(r.fixedPaise)}
                      </span>
                    </td>
                    <td>
                      <div>Payer: {r.payer}</div>
                      <span className="entity-cell__sub">To: {r.recipient} · Remit: {r.remittedBy}</span>
                    </td>
                    <td>
                      <div>{r.scope?.level || 'GLOBAL'}</div>
                      <span className="entity-cell__sub">Priority {r.priority}</span>
                    </td>
                    <td>
                      <StatusBadge
                        status={r.status === 'PUBLISHED' ? 'paid' : r.status === 'DRAFT' ? 'pending' : 'rejected'}
                        label={r.status}
                      />
                    </td>
                    <td className="is-right">
                      <div className="row-actions">
                        <Button variant="icon" title="Version history" icon={<Eye size={15} />} onClick={() => handleOpenVersions(r)} />
                        {r.status !== 'ARCHIVED' && (
                          <Button variant="icon" title="Edit rule" icon={<Edit size={15} />} onClick={() => openEditRule(r)} />
                        )}
                        {r.status !== 'PUBLISHED' && r.status !== 'ARCHIVED' && (
                          <Button size="sm" variant="primary" icon={<Play size={13} />} onClick={() => handleRuleAction(r._id, 'publish')}>
                            Publish
                          </Button>
                        )}
                        {r.status === 'PUBLISHED' && (
                          <Button size="sm" variant="ghost" icon={<Ban size={13} />} onClick={() => handleRuleAction(r._id, 'deactivate')}>
                            Pause
                          </Button>
                        )}
                        {r.status !== 'ARCHIVED' && (
                          <Button variant="icon" title="Archive rule" icon={<Archive size={15} />} onClick={() => handleRuleAction(r._id, 'archive')} />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {ruleModalOpen && (
        <Modal title={editingRuleId ? 'Edit Billing Rule' : 'New Billing Rule'} onClose={() => setRuleModalOpen(false)}>
          <form onSubmit={handleSaveRule} className="auth-form" noValidate>
            {ruleFormError && <ErrorBanner message={ruleFormError} />}
            <div className="form-field">
              <label htmlFor="br-rule-key" className="form-label">Stable Rule Key</label>
              <input
                id="br-rule-key"
                type="text"
                disabled={Boolean(editingRuleId)}
                className={`input-field mono${ruleErrors.ruleKey ? ' is-invalid' : ''}`}
                value={ruleForm.ruleKey}
                onChange={(e) => {
                  setRuleForm({ ...ruleForm, ruleKey: e.target.value });
                  setRuleErrors((prev) => clearFieldError(prev, 'ruleKey'));
                }}
              />
              <FieldError error={ruleErrors.ruleKey} />
            </div>
            <div className="form-field">
              <label htmlFor="br-rule-name" className="form-label">Display Name</label>
              <input
                id="br-rule-name"
                type="text"
                className={`input-field${ruleErrors.name ? ' is-invalid' : ''}`}
                value={ruleForm.name}
                onChange={(e) => {
                  setRuleForm({ ...ruleForm, name: e.target.value });
                  setRuleErrors((prev) => clearFieldError(prev, 'name'));
                }}
              />
              <FieldError error={ruleErrors.name} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="form-field">
                <label className="form-label">Rule Type</label>
                <Dropdown value={ruleForm.type} onChange={(val) => setRuleForm({ ...ruleForm, type: val })} options={['GST', 'TAX', 'PLATFORM_FEE', 'COMMISSION', 'SERVICE_CHARGE', 'HANDLING_FEE', 'CUSTOM_FEE']} />
              </div>
              <div className="form-field">
                <label className="form-label">Value Type</label>
                <Dropdown value={ruleForm.valueType} onChange={(val) => setRuleForm({ ...ruleForm, valueType: val })} options={[{ value: 'PERCENTAGE', label: 'Percentage (%)' }, { value: 'FIXED_PAISE', label: 'Fixed INR (₹)' }]} />
              </div>
            </div>
            {ruleForm.valueType === 'PERCENTAGE' ? (
              <div className="form-field">
                <label htmlFor="br-rule-rate" className="form-label">Rate (%)</label>
                <input id="br-rule-rate" type="number" step="0.01" min="0" max="100" className={`input-field num${ruleErrors.ratePercent ? ' is-invalid' : ''}`} value={ruleForm.ratePercent} onChange={(e) => setRuleForm({ ...ruleForm, ratePercent: e.target.value })} />
                <FieldError error={ruleErrors.ratePercent} />
              </div>
            ) : (
              <div className="form-field">
                <label htmlFor="br-rule-fixed" className="form-label">Fixed Amount (₹)</label>
                <input id="br-rule-fixed" type="number" step="0.01" min="0" className={`input-field num${ruleErrors.fixedInr ? ' is-invalid' : ''}`} value={ruleForm.fixedInr} onChange={(e) => setRuleForm({ ...ruleForm, fixedInr: e.target.value })} />
                <FieldError error={ruleErrors.fixedInr} />
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="form-field">
                <label className="form-label">Payer</label>
                <Dropdown value={ruleForm.payer} onChange={(val) => setRuleForm({ ...ruleForm, payer: val })} options={['CUSTOMER', 'PROVIDER', 'COMPANY']} />
              </div>
              <div className="form-field">
                <label className="form-label">Recipient</label>
                <Dropdown value={ruleForm.recipient} onChange={(val) => setRuleForm({ ...ruleForm, recipient: val })} options={['COMPANY', 'TAX_AUTHORITY', 'PROVIDER']} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="form-field">
                <label className="form-label">Remitted By</label>
                <Dropdown value={ruleForm.remittedBy} onChange={(val) => setRuleForm({ ...ruleForm, remittedBy: val })} options={['COMPANY', 'PROVIDER', 'NONE']} />
              </div>
              <div className="form-field">
                <label className="form-label">Tax Inclusion</label>
                <Dropdown value={ruleForm.taxInclusion} onChange={(val) => setRuleForm({ ...ruleForm, taxInclusion: val })} options={['EXCLUSIVE', 'INCLUSIVE']} />
              </div>
            </div>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setRuleModalOpen(false)}>Cancel</Button>
              <Button type="button" variant="outline" onClick={() => handlePreview(buildRulePayload())}>Preview</Button>
              <Button type="submit" variant="primary" loading={ruleSaving}>Save Rule</Button>
            </div>
          </form>
        </Modal>
      )}

      {versionsModal && (
        <Modal title={`Versions — ${versionsModal.rule.name}`} onClose={() => setVersionsModal(null)}>
          {versionsModal.versions.length === 0 ? (
            <p className="entity-cell__sub">No published versions recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {versionsModal.versions.map((v) => (
                <div key={v._id} style={{ padding: 10, border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 13 }}>
                  <strong>v{v.version} · {v.action}</strong> — {formatDateTime(v.createdAt)}
                  <div className="entity-cell__sub">{v.reason || '—'}</div>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
};

export default BillingRulesSettingsPage;
