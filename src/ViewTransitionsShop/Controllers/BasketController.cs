using Microsoft.AspNetCore.Mvc;
using ViewTransitionsShop.Models;

namespace ViewTransitionsShop.Controllers;

// A form page that posts back to itself. A missing field re-renders the same view
// with the errors, which is a full page load like any other.
public class BasketController : Controller
{
    public IActionResult Checkout() => View(new CheckoutForm());

    [HttpPost]
    [ValidateAntiForgeryToken]
    public IActionResult Checkout(CheckoutForm form)
    {
        if (!ModelState.IsValid)
        {
            return View(form);
        }

        return RedirectToAction("Index", "Products");
    }
}
