import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="py-20 text-center">
      <p className="font-display text-6xl font-bold text-pitch-400">404</p>
      <h1 className="mt-2 text-xl font-semibold">That page went for a duck.</h1>
      <Link to="/" className="mt-4 inline-block font-semibold text-pitch-400 hover:text-pitch-300">Back to matches</Link>
    </div>
  );
}
