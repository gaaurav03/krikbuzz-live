import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Button } from '../components/common/Button.jsx';

function Field({ id, label, error, ...props }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input
        id={id}
        className="h-11 w-full rounded-lg border border-ink-600 bg-ink-800 px-3 text-sm placeholder:text-fg-subtle focus:border-pitch-400 focus:outline-none aria-[invalid=true]:border-wicket"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
      {error && <p id={`${id}-error`} className="text-xs text-wicket">{error}</p>}
    </div>
  );
}

function validate(mode, values) {
  const errors = {};
  if (mode === 'signup' && values.name.trim().length < 2) errors.name = 'Enter at least 2 characters.';
  if (!/^\S+@\S+\.\S+$/.test(values.email)) errors.email = 'Enter a valid email address.';
  if (mode === 'signup' ? values.password.length < 8 : !values.password) errors.password = mode === 'signup' ? 'Use at least 8 characters.' : 'Enter your password.';
  return errors;
}

/** Shared login / signup page. */
export function AuthPage({ mode }) {
  const { login, signup, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = location.state?.from ?? '/match/demo';
  const [values, setValues] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const isSignup = mode === 'signup';

  if (isAuthenticated) return <Navigate to={next} replace />;

  const update = (field) => (event) => setValues((v) => ({ ...v, [field]: event.target.value }));

  const onSubmit = async (event) => {
    event.preventDefault();
    const found = validate(mode, values);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await (isSignup ? signup(values) : login({ email: values.email, password: values.password }));
      navigate(next, { replace: true });
    } catch (error) {
      setFormError(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm pt-6 sm:pt-12">
      <h1 className="font-display text-3xl font-bold">{isSignup ? 'Join Krikbuzz Live' : 'Welcome back'}</h1>
      <p className="mt-1 text-sm text-fg-muted">{isSignup ? 'Predict overs, chat with fans and climb the leaderboard.' : 'Log in to predict and chat.'}</p>

      <form onSubmit={onSubmit} noValidate className="panel mt-6 space-y-4 p-5">
        {isSignup && <Field id="name" label="Display name" autoComplete="nickname" value={values.name} onChange={update('name')} error={errors.name} maxLength={40} />}
        <Field id="email" label="Email" type="email" autoComplete="email" value={values.email} onChange={update('email')} error={errors.email} />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          value={values.password}
          onChange={update('password')}
          error={errors.password}
        />
        {formError && <p role="alert" className="rounded-lg bg-wicket/10 px-3 py-2 text-sm text-wicket">{formError}</p>}
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          {isSignup ? 'Create account' : 'Log in'}
        </Button>
      </form>

      <p className="mt-4 text-center text-sm text-fg-muted">
        {isSignup ? 'Already have an account? ' : 'New here? '}
        <Link to={isSignup ? '/login' : '/signup'} state={location.state} className="font-semibold text-pitch-400 hover:text-pitch-300">
          {isSignup ? 'Log in' : 'Create an account'}
        </Link>
      </p>
    </div>
  );
}
