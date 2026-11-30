export default function CategorySticker({ category, size = 24, animated = false }) {
  const asset = `/stickers/${category.id}`;

  return (
    <picture className="category-sticker" aria-hidden="true">
      {animated && (
        <source media="(prefers-reduced-motion: no-preference)" srcSet={`${asset}.webp`} />
      )}
      <img src={`${asset}.png`} alt="" width={size} height={size} />
    </picture>
  );
}
