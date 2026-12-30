import { Link, NavLink } from 'react-router-dom';

const navClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? 'public-nav__link public-nav__link--active' : 'public-nav__link';

export function PublicNav() {
    return (
        <header className="public-nav">
            <Link to="/" className="public-nav__brand">
                Vic Fires
            </Link>
            <nav className="public-nav__links" aria-label="Public">
                <NavLink to="/map" className={navClass}>
                    Map
                </NavLink>
                <NavLink to="/stories" className={navClass}>
                    Stories
                </NavLink>
            </nav>
        </header>
    );
}
