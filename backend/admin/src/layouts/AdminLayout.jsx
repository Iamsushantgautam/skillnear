import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { NavLink, Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Store,
  Briefcase,
  FolderKanban,
  Wrench,
  UserCheck,
  ClipboardList,
  SlidersHorizontal,
  Calendar,
  Flag,
  LogOut,
  Bell,
  CreditCard,
  Receipt,
  Wallet,
  Scale,
  History,
  PieChart,
  Images,
  Menu,
  X,
  Radio,
  HelpCircle,
  ChevronDown,
} from 'lucide-react';
import useAuthStore from '../store/useAuthStore';
import api from '../utils/api';
import Button from '../components/Button';
import BrandLogo from '../components/BrandLogo';
import Avatar from '../components/Avatar';

const NAV_STORAGE_KEY = 'skillnear_admin_nav_groups_v1';

const ROUTE_TITLES = {
  '/': { group: '', title: 'Overview' },
  '/users': { group: 'User Management', title: 'Users' },
  '/provider-applications': { group: 'Provider Management', title: 'Provider Applications' },
  '/provider-roles': { group: 'Provider Management', title: 'Provider Roles' },
  '/providers-moderation': { group: 'Provider Management', title: 'Providers & Rates' },
  '/categories': { group: 'Catalog Management', title: 'Catalog' },
  '/services': { group: 'Catalog Management', title: 'Services' },
  '/shops': { group: 'Catalog Management', title: 'Shops' },
  '/home-carousels': { group: 'Content Management', title: 'Home Carousels' },
  '/gallery': { group: 'Content Management', title: 'Media Vault' },
  '/activity': { group: 'Operations', title: 'Bookings' },
  '/matching-monitor': { group: 'Operations', title: 'Live Matching' },
  '/reports': { group: 'Operations', title: 'Reports' },
  '/help-center': { group: 'Support', title: 'Help Center' },
  '/finance': { group: 'Finance', title: 'Finance Overview' },
  '/finance/payments': { group: 'Finance', title: 'Customer Payments' },
  '/finance/settlements': { group: 'Finance', title: 'Provider Settlements' },
  '/finance/withdrawals': { group: 'Finance', title: 'Withdrawals' },
  '/finance/rules': { group: 'Finance', title: 'Billing Rules & Settings' },
  '/finance/audit': { group: 'Finance', title: 'Finance Audit' },
  '/billing': { group: 'Finance', title: 'Finance' },
  '/transactions': { group: 'Finance', title: 'Customer Payments' },
};

const isPathMatch = (pathname, targetPath) => {
  if (targetPath === '/' || targetPath === '/finance') return pathname === targetPath;
  return pathname === targetPath || pathname.startsWith(`${targetPath}/`);
};

const loadStoredGroups = (fallback) => {
  try {
    const raw = window.localStorage.getItem(NAV_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...fallback, ...parsed };
    }
  } catch {
    /* ignore storage errors */
  }
  return fallback;
};

const AdminLayout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuthStore();
  const [counts, setCounts] = useState({
    pendingUsers: 0,
    pendingApplications: 0,
    pendingShops: 0,
    pendingServices: 0,
    unreadSupport: 0,
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navGroups = useMemo(
    () => [
      {
        id: 'users',
        label: 'User Management',
        items: [
          {
            name: 'Users',
            path: '/users',
            icon: <Users size={17} strokeWidth={1.7} />,
            badge: counts.pendingUsers,
          },
        ],
      },
      {
        id: 'providers',
        label: 'Provider Management',
        items: [
          {
            name: 'Provider Applications',
            path: '/provider-applications',
            icon: <ClipboardList size={17} strokeWidth={1.7} />,
            badge: counts.pendingApplications,
          },
          {
            name: 'Provider Roles',
            path: '/provider-roles',
            icon: <UserCheck size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Providers & Rates',
            path: '/providers-moderation',
            icon: <Briefcase size={17} strokeWidth={1.7} />,
          },
        ],
      },
      {
        id: 'catalog',
        label: 'Catalog Management',
        items: [
          {
            name: 'Catalog',
            path: '/categories',
            icon: <FolderKanban size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Services',
            path: '/services',
            icon: <Wrench size={17} strokeWidth={1.7} />,
            badge: counts.pendingServices,
          },
          {
            name: 'Shops',
            path: '/shops',
            icon: <Store size={17} strokeWidth={1.7} />,
            badge: counts.pendingShops,
          },
        ],
      },
      {
        id: 'content',
        label: 'Content Management',
        items: [
          {
            name: 'Home Carousels',
            path: '/home-carousels',
            icon: <SlidersHorizontal size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Media Vault',
            path: '/gallery',
            icon: <Images size={17} strokeWidth={1.7} />,
          },
        ],
      },
      {
        id: 'operations',
        label: 'Operations',
        items: [
          {
            name: 'Bookings',
            path: '/activity',
            icon: <Calendar size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Live Matching',
            path: '/matching-monitor',
            icon: <Radio size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Reports',
            path: '/reports',
            icon: <Flag size={17} strokeWidth={1.7} />,
          },
        ],
      },
      {
        id: 'support',
        label: 'Support',
        items: [
          {
            name: 'Help Center',
            path: '/help-center',
            icon: <HelpCircle size={17} strokeWidth={1.7} />,
            badge: counts.unreadSupport,
          },
        ],
      },
      {
        id: 'finance',
        label: 'Finance',
        items: [
          {
            name: 'Finance Overview',
            path: '/finance',
            icon: <PieChart size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Customer Payments',
            path: '/finance/payments',
            icon: <CreditCard size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Provider Settlements',
            path: '/finance/settlements',
            icon: <Scale size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Withdrawals',
            path: '/finance/withdrawals',
            icon: <Wallet size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Billing Rules & Settings',
            path: '/finance/rules',
            icon: <Receipt size={17} strokeWidth={1.7} />,
          },
          {
            name: 'Finance Audit',
            path: '/finance/audit',
            icon: <History size={17} strokeWidth={1.7} />,
          },
        ],
      },
    ],
    [counts]
  );

  const defaultOpenGroups = useMemo(
    () => ({
      users: true,
      providers: true,
      catalog: true,
      content: true,
      operations: true,
      support: true,
      finance: true,
    }),
    []
  );

  const [openGroups, setOpenGroups] = useState(() => loadStoredGroups(defaultOpenGroups));

  const toggleGroup = useCallback((groupId) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        window.localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  }, []);

  // Always ensure the group holding the current active route is visible
  useEffect(() => {
    const activeGroup = navGroups.find((g) =>
      g.items.some((item) => isPathMatch(location.pathname, item.path))
    );
    if (!activeGroup) return;
    setOpenGroups((prev) => {
      if (prev[activeGroup.id]) return prev;
      const next = { ...prev, [activeGroup.id]: true };
      try {
        window.localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  }, [location.pathname, navGroups]);

  useEffect(() => {
    const fetchCounts = async () => {
      if (!user) return;
      try {
        const [analyticsRes, supportRes] = await Promise.all([
          api.get('/api/admin/analytics'),
          api.get('/api/admin/support/unread-count').catch(() => ({ data: { unreadThreads: 0 } })),
        ]);
        const data = analyticsRes.data;
        setCounts({
          pendingUsers: data.users?.pendingProviders || 0,
          pendingApplications: data.providerApplications?.pending || 0,
          pendingShops: data.shops?.pendingShops || 0,
          pendingServices: data.services?.pendingServices || 0,
          unreadSupport: Number(supportRes?.data?.unreadThreads || 0),
        });
      } catch {
        /* keep quiet when analytics badge fetch fails */
      }
    };
    fetchCounts();
  }, [user, location.pathname]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const totalPending =
    counts.pendingUsers + counts.pendingApplications + counts.pendingShops + counts.pendingServices;

  const routeMeta = useMemo(() => {
    if (ROUTE_TITLES[location.pathname]) return ROUTE_TITLES[location.pathname];
    if (location.pathname.startsWith('/shops/new')) {
      return { group: 'Catalog Management', title: 'Add Shop' };
    }
    if (location.pathname.startsWith('/shops/')) {
      return { group: 'Catalog Management', title: 'Edit Shop' };
    }
    if (location.pathname.startsWith('/users/') && location.pathname.endsWith('/gallery')) {
      return { group: 'User Management', title: 'User Media' };
    }
    if (location.pathname.startsWith('/users/') && location.pathname.endsWith('/transactions')) {
      return { group: 'User Management', title: 'Payment History' };
    }
    if (location.pathname.startsWith('/users/')) {
      return { group: 'User Management', title: 'User Record' };
    }
    return { group: '', title: 'Operations' };
  }, [location.pathname]);

  const handleQueueClick = () => {
    const candidates = [
      { count: counts.pendingApplications, to: '/provider-applications' },
      { count: counts.pendingShops, to: '/shops?tab=requests' },
      { count: counts.pendingServices, to: '/services' },
      { count: counts.pendingUsers, to: '/users' },
    ].sort((a, b) => b.count - a.count);
    navigate(candidates[0].count > 0 ? candidates[0].to : '/provider-applications');
  };

  return (
    <div className="admin-shell">
      {mobileMenuOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside className={`sidebar${mobileMenuOpen ? ' is-open' : ''}`} aria-label="Admin navigation">
        <div className="sidebar__brand">
          <Link to="/" className="sidebar__brand-link">
            <BrandLogo size={32} className="sidebar__logo" />
            <span className="sidebar__brand-text">
              <span className="sidebar__title">SkillNear</span>
              <span className="sidebar__subtitle">Admin</span>
            </span>
          </Link>
          <Button
            variant="icon"
            className="sidebar__close"
            title="Close navigation"
            ariaLabel="Close navigation"
            onClick={() => setMobileMenuOpen(false)}
            icon={<X size={18} strokeWidth={1.7} />}
          />
        </div>

        <nav className="sidebar__nav" aria-label="Main sections">
          <div className="sidebar__top-item">
            <NavLink
              to="/"
              end
              className={({ isActive }) => `sidebar__link${isActive ? ' is-active' : ''}`}
            >
              <span className="sidebar__link-icon" aria-hidden="true">
                <LayoutDashboard size={17} strokeWidth={1.7} />
              </span>
              <span className="sidebar__link-label">Overview</span>
            </NavLink>
          </div>

          {navGroups.map((group) => {
            const isOpen = Boolean(openGroups[group.id]);
            const groupBadge = group.items.reduce((sum, item) => sum + (Number(item.badge) || 0), 0);
            const hasActiveChild = group.items.some((item) =>
              isPathMatch(location.pathname, item.path)
            );
            const panelId = `sidebar-group-${group.id}`;

            return (
              <div
                key={group.id}
                className={`sidebar__group${isOpen ? ' is-open' : ''}${hasActiveChild ? ' has-active' : ''}`}
              >
                <button
                  type="button"
                  className="sidebar__group-btn"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span className="sidebar__group-label">{group.label}</span>
                  <span className="sidebar__group-meta">
                    {!isOpen && hasActiveChild && (
                      <span className="sidebar__group-dot" aria-hidden="true" />
                    )}
                    {!isOpen && groupBadge > 0 && (
                      <span className="sidebar__count sidebar__count--compact">{groupBadge}</span>
                    )}
                    <ChevronDown
                      size={14}
                      strokeWidth={1.8}
                      className="sidebar__group-chevron"
                      aria-hidden="true"
                    />
                  </span>
                </button>

                <div id={panelId} className="sidebar__group-panel" aria-hidden={!isOpen}>
                  <div className="sidebar__group-inner">
                    {group.items.map((link) => {
                      const active = isPathMatch(location.pathname, link.path);
                      return (
                        <NavLink
                          key={link.path}
                          to={link.path}
                          end={link.path === '/' || link.path === '/finance'}
                          tabIndex={isOpen ? 0 : -1}
                          className={`sidebar__link${active ? ' is-active' : ''}`}
                        >
                          <span className="sidebar__link-icon" aria-hidden="true">
                            {link.icon}
                          </span>
                          <span className="sidebar__link-label">{link.name}</span>
                          {link.badge > 0 && (
                            <span className="sidebar__count">{link.badge}</span>
                          )}
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        <div className="sidebar__footer">
          <div className="sidebar__account">
            <Avatar src={user?.avatar} name={user?.name || 'Admin'} size={32} radius="full" />
            <div className="sidebar__account-text">
              <div className="sidebar__account-name">{user?.name || 'Admin'}</div>
              <div className="sidebar__account-email">{user?.email || 'admin@skillnear.com'}</div>
            </div>
          </div>
          <Button
            variant="ghost"
            fullWidth
            onClick={handleLogout}
            icon={<LogOut size={16} strokeWidth={1.7} />}
            className="sidebar__logout"
          >
            Sign out
          </Button>
        </div>
      </aside>

      <div className="main-wrapper">
        <header className="topbar">
          <div className="topbar__left">
            <Button
              variant="icon"
              className="topbar__menu-btn"
              title="Open navigation"
              ariaLabel="Open navigation"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              icon={<Menu size={19} strokeWidth={1.7} />}
            />
            <div className="topbar__crumb">
              {routeMeta.group && (
                <>
                  <span className="topbar__crumb-group">{routeMeta.group}</span>
                  <span className="topbar__crumb-sep" aria-hidden="true">/</span>
                </>
              )}
              <span className="topbar__context">{routeMeta.title}</span>
            </div>
          </div>

          <div className="topbar__right">
            <Button
              variant={totalPending > 0 ? 'secondary' : 'ghost'}
              size="sm"
              count={totalPending > 0 ? totalPending : null}
              countAlert={totalPending > 0}
              ariaLabel="Pending approvals"
              onClick={handleQueueClick}
              icon={<Bell size={15} strokeWidth={1.7} />}
            >
              Queue
            </Button>

            <div className="topbar__profile">
              <Avatar src={user?.avatar} name={user?.name || 'Admin'} size={34} radius="full" />
              <div className="topbar__profile-text">
                <div className="topbar__name">{user?.name || 'Admin'}</div>
                <div className="topbar__email">{user?.email || 'admin@skillnear.com'}</div>
              </div>
            </div>
          </div>
        </header>

        <main className="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
