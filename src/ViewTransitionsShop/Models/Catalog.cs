using System.Collections.Concurrent;

namespace ViewTransitionsShop.Models;

public sealed record Product(int Id, string Name, string Blurb, decimal Price, string Image);

public sealed class Catalog
{
    public IReadOnlyList<Product> All { get; } =
    [
        new(1, "Desk lamp", "A small lamp with a warm light and a heavy base.", 39.00m, "lamp.svg"),
        new(2, "Mug", "A plain stoneware mug that keeps coffee hot.", 12.50m, "mug.svg"),
        new(3, "Armchair", "A deep armchair in green wool, for long reads.", 349.00m, "armchair.svg"),
        new(4, "Plant pot", "A terracotta pot with a saucer, 20 cm across.", 18.00m, "pot.svg"),
        new(5, "Wall clock", "A quiet wall clock with no ticking.", 45.00m, "clock.svg"),
        new(6, "Notebook", "A dot-grid notebook with 192 pages.", 9.90m, "notebook.svg"),
    ];

    public Product? Find(int id) => All.FirstOrDefault(p => p.Id == id);
}

public sealed class Basket
{
    private readonly ConcurrentQueue<int> _items = new();

    public void Add(int productId) => _items.Enqueue(productId);

    public int Count => _items.Count;
}
