using System.ComponentModel.DataAnnotations;

namespace ViewTransitionsShop.Models;

public sealed class CheckoutForm
{
    [Required]
    public string? Name { get; set; }

    [Required, EmailAddress]
    public string? Email { get; set; }

    [Required]
    public string? Address { get; set; }
}
