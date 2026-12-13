using Microsoft.AspNetCore.Mvc;
using ViewTransitionsShop.Models;

namespace ViewTransitionsShop.Controllers;

public class ProductsController(Catalog catalog, Basket basket) : Controller
{
    // GET /Products?featured=3 also shows product 3 in a "Featured" card above the grid.
    // That puts the same view-transition-name on two images of the list page, which is
    // the duplicate-name case the check script looks at.
    public IActionResult Index(int? featured)
    {
        ViewData["Featured"] = featured is int id ? catalog.Find(id) : null;
        ViewData["BasketCount"] = basket.Count;
        return View(catalog.All);
    }

    public IActionResult Details(int id)
    {
        var product = catalog.Find(id);
        return product is null ? NotFound() : View(product);
    }

    // A normal post-redirect-get: the form on the detail page posts here,
    // and the browser follows a 302 back to the list.
    [HttpPost]
    [ValidateAntiForgeryToken]
    public IActionResult AddToBasket(int id)
    {
        if (catalog.Find(id) is null)
        {
            return NotFound();
        }

        basket.Add(id);
        return RedirectToAction(nameof(Index));
    }
}
